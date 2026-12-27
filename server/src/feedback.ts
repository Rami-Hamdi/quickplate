import { Router } from "express";
import { z } from "zod";
import { prisma } from "./db";
import { requireAuth } from "./auth";
import { HttpError, fail } from "./orders";

export const feedbackRouter = Router();

// ---------- Ratings (customers) ----------
const reviewSchema = z.object({
  menuItemId: z.number().int().positive(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(300).optional(),
});

feedbackRouter.post("/reviews", requireAuth("CUSTOMER"), async (req, res) => {
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const { menuItemId, rating, comment } = parsed.data;
  const userId = (req as any).user.id as number;

  try {
    // you can only rate meals from an order you really picked up
    const bought = await prisma.orderItem.findFirst({
      where: { menuItemId, order: { userId, status: "PICKED_UP" } },
    });
    if (!bought) throw new HttpError(403, "You can only rate meals from orders you picked up");

    const existing = await prisma.review.findFirst({ where: { userId, menuItemId } });
    const review = existing
      ? await prisma.review.update({ where: { id: existing.id }, data: { rating, comment } })
      : await prisma.review.create({ data: { userId, menuItemId, rating, comment } });
    res.status(existing ? 200 : 201).json(review);
  } catch (e) {
    fail(res, e);
  }
});

feedbackRouter.get("/reviews/my", requireAuth("CUSTOMER"), async (req, res) => {
  res.json(
    await prisma.review.findMany({
      where: { userId: (req as any).user.id },
      select: { menuItemId: true, rating: true, comment: true },
    })
  );
});

// ---------- Analytics (managers) ----------
feedbackRouter.get("/manager/stats", requireAuth("MANAGER"), async (req, res) => {
  try {
    const fpId = Number(req.query.foodPointId) || undefined;
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const weekStart = new Date(dayStart);
    weekStart.setDate(weekStart.getDate() - 6);
    const key = (d: Date) => d.toLocaleDateString("en-CA");

    const [orders, slots, reviews] = await Promise.all([
      prisma.order.findMany({
        where: {
          ...(fpId ? { foodPointId: fpId } : {}),
          createdAt: { gte: weekStart },
          status: { notIn: ["CANCELLED", "PLACED"] },
        },
        include: { items: { include: { menuItem: { select: { name: true } } } } },
      }),
      prisma.timeSlot.findMany({
        where: { ...(fpId ? { foodPointId: fpId } : {}), startTime: { gte: dayStart, lt: dayEnd } },
        orderBy: { startTime: "asc" },
      }),
      prisma.review.findMany({
        where: fpId ? { menuItem: { foodPointId: fpId } } : {},
        select: { rating: true, menuItem: { select: { name: true } } },
      }),
    ]);

    const portions = (list: typeof orders) =>
      list.reduce((s, o) => s + o.items.reduce((a, i) => a + i.quantity, 0), 0);
    const lost = (list: typeof orders) => portions(list.filter((o) => o.status === "EXPIRED"));
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

    const today = orders.filter((o) => o.createdAt >= dayStart);

    // waste per day for the last 7 days (portions never collected / portions ordered)
    const wasteByDay: { label: string; wastePct: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart);
      d.setDate(d.getDate() + i);
      const dayOrders = orders.filter((o) => key(o.createdAt) === key(d));
      wasteByDay.push({
        label: d.toLocaleDateString("en-GB", { weekday: "short" }),
        wastePct: pct(lost(dayOrders), portions(dayOrders)),
      });
    }

    // demand per pickup slot (food points with the same slot time are added together)
    const demandMap = new Map<string, { startTime: Date; booked: number; capacity: number }>();
    for (const s of slots) {
      const k = s.startTime.toISOString();
      const d = demandMap.get(k) ?? { startTime: s.startTime, booked: 0, capacity: 0 };
      d.booked += s.bookedCount;
      d.capacity += s.capacity;
      demandMap.set(k, d);
    }
    const demand = Array.from(demandMap.values()).sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    const peak = demand.reduce<{ startTime: Date; booked: number } | null>(
      (best, d) => (!best || d.booked > best.booked ? { startTime: d.startTime, booked: d.booked } : best),
      null
    );

    // per meal: today's portions, uncollected portions, and a suggested production for tomorrow
    const meals = new Map<string, { today: number; lost: number; week: number; days: Set<string> }>();
    for (const o of orders) {
      for (const i of o.items) {
        const m = meals.get(i.menuItem.name) ?? { today: 0, lost: 0, week: 0, days: new Set<string>() };
        m.week += i.quantity;
        m.days.add(key(o.createdAt));
        if (o.createdAt >= dayStart) {
          m.today += i.quantity;
          if (o.status === "EXPIRED") m.lost += i.quantity;
        }
        meals.set(i.menuItem.name, m);
      }
    }

    const ratings = new Map<string, { sum: number; n: number }>();
    for (const r of reviews) {
      const s = ratings.get(r.menuItem.name) ?? { sum: 0, n: 0 };
      s.sum += r.rating;
      s.n += 1;
      ratings.set(r.menuItem.name, s);
    }
    const avg = (sum: number, n: number) => (n ? Math.round((sum / n) * 10) / 10 : null);

    res.json({
      kpis: {
        ordersToday: today.length,
        revenueToday: today.reduce((s, o) => s + Number(o.totalPrice), 0),
        portionsToday: portions(today),
        uncollectedToday: lost(today),
        wastePct: pct(lost(today), portions(today)),
        avgRating: avg(reviews.reduce((s, r) => s + r.rating, 0), reviews.length),
        peak,
      },
      demand,
      wasteByDay,
      meals: Array.from(meals, ([name, m]) => ({
        name,
        portionsToday: m.today,
        uncollectedToday: m.lost,
        suggestedPrep: Math.ceil((m.week / m.days.size) * 1.05),
        avgRating: avg(ratings.get(name)?.sum ?? 0, ratings.get(name)?.n ?? 0),
        reviewCount: ratings.get(name)?.n ?? 0,
      })).sort((a, b) => b.portionsToday - a.portionsToday),
    });
  } catch (e) {
    fail(res, e);
  }
});

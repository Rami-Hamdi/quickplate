import "dotenv/config";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "./db";
import { sign, requireAuth } from "./auth";
import { ordersRouter } from "./orders";
import { staffRouter } from "./staff";
import { feedbackRouter } from "./feedback";
import { adminRouter } from "./admin";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/", (_req, res) => {
  res.json({ app: "QuickPlate API", status: "running" });
});

// ---------- Auth ----------
const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  customerType: z.enum(["STUDENT", "FACULTY", "ADMIN_STAFF"]),
});

app.post("/api/auth/register", async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const { name, email, password, customerType } = parsed.data;

  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return res.status(409).json({ error: "Email already used" });

  const user = await prisma.user.create({
    data: { name, email, customerType, passwordHash: await bcrypt.hash(password, 10) },
  });
  res.status(201).json({ token: sign({ id: user.id, role: user.role }), role: user.role, name: user.name });
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  const user = await prisma.user.findUnique({ where: { email: String(email ?? "") } });
  if (!user || !(await bcrypt.compare(String(password ?? ""), user.passwordHash)))
    return res.status(401).json({ error: "Wrong email or password" });
  res.json({ token: sign({ id: user.id, role: user.role }), role: user.role, name: user.name });
});

app.get("/api/me", requireAuth(), async (req, res) => {
  const me = await prisma.user.findUnique({
    where: { id: (req as any).user.id },
    select: { id: true, name: true, email: true, role: true, customerType: true },
  });
  res.json(me);
});

// ---------- Feature 1: food points with a live crowd level ----------
// crowd level = how full the next three pickup slots (about 30 minutes) are
app.get("/api/food-points", async (_req, res) => {
  const foodPoints = await prisma.foodPoint.findMany({ orderBy: { id: "asc" } });
  const now = new Date();
  const result = [];
  for (const fp of foodPoints) {
    const upcoming = await prisma.timeSlot.findMany({
      where: { foodPointId: fp.id, endTime: { gte: now } },
      orderBy: { startTime: "asc" },
      take: 3,
    });
    const booked = upcoming.reduce((s, x) => s + x.bookedCount, 0);
    const capacity = upcoming.reduce((s, x) => s + x.capacity, 0);
    const ratio = capacity ? booked / capacity : 0;
    result.push({
      ...fp,
      crowdLevel: ratio >= 0.5 ? "HIGH" : ratio >= 0.25 ? "MEDIUM" : "LOW",
      crowdPct: Math.round(ratio * 100),
    });
  }
  res.json(result);
});

app.get("/api/food-points/:id/menu", async (req, res) => {
  const now = new Date();
  const menuDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const foodPointId = Number(req.params.id);

  const items = await prisma.menuItem.findMany({
    where: { foodPointId, menuDate },
    include: { allergens: true },
    orderBy: { name: "asc" },
  });

  // a meal has one row per day, so the rating is averaged by meal name
  const reviews = await prisma.review.findMany({
    where: { menuItem: { foodPointId } },
    select: { rating: true, menuItem: { select: { name: true } } },
  });
  const stats = new Map<string, { sum: number; n: number }>();
  for (const r of reviews) {
    const s = stats.get(r.menuItem.name) ?? { sum: 0, n: 0 };
    s.sum += r.rating;
    s.n += 1;
    stats.set(r.menuItem.name, s);
  }

  res.json(
    items.map((i) => {
      const s = stats.get(i.name);
      return {
        ...i,
        available: i.stockQty > 0,
        avgRating: s ? Math.round((s.sum / s.n) * 10) / 10 : null,
        reviewCount: s?.n ?? 0,
      };
    })
  );
});

// ---------- Other features ----------
app.use("/api", ordersRouter);
app.use("/api", staffRouter);
app.use("/api", feedbackRouter);
app.use("/api", adminRouter);

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`API running on http://localhost:${port}`));

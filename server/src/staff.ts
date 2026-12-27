import { Router } from "express";
import { z } from "zod";
import { prisma } from "./db";
import { requireAuth } from "./auth";
import { HttpError, fail } from "./orders";

export const staffRouter = Router();

async function staffFoodPoint(userId: number) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { foodPointId: true } });
  if (!u?.foodPointId)
    throw new HttpError(403, "This staff account is not assigned to a food point");
  return u.foodPointId;
}

// ---------- Live order queue ----------
staffRouter.get("/staff/orders", requireAuth("STAFF"), async (req, res) => {
  try {
    const foodPointId = await staffFoodPoint((req as any).user.id);
    const orders = await prisma.order.findMany({
      where: { foodPointId, status: { in: ["RECEIVED", "PREPARING", "READY"] } },
      orderBy: [{ timeSlot: { startTime: "asc" } }, { createdAt: "asc" }],
      include: {
        items: { include: { menuItem: { select: { name: true } } } },
        timeSlot: true,
      },
    });
    res.json(orders);
  } catch (e) {
    fail(res, e);
  }
});

// ---------- RECEIVED -> PREPARING -> READY -> (EXPIRED if never collected) ----------
const statusSchema = z.object({ status: z.enum(["PREPARING", "READY", "EXPIRED"]) });

staffRouter.patch("/staff/orders/:id/status", requireAuth("STAFF"), async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const to = parsed.data.status;
  const from = to === "PREPARING" ? "RECEIVED" : to === "READY" ? "PREPARING" : "READY";
  const id = Number(req.params.id);

  try {
    const foodPointId = await staffFoodPoint((req as any).user.id);
    const changed = await prisma.order.updateMany({
      where: { id, foodPointId, status: from },
      data: { status: to },
    });
    if (changed.count === 0)
      throw new HttpError(409, `Order must be ${from} (and belong to your food point) to become ${to}`);
    res.json(await prisma.order.findUnique({ where: { id } }));
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Validate the customer's QR code at pickup ----------
staffRouter.post("/staff/pickup/validate", requireAuth("STAFF"), async (req, res) => {
  const token = String(req.body?.token ?? "");
  try {
    const foodPointId = await staffFoodPoint((req as any).user.id);

    const result = await prisma.$transaction(async (tx) => {
      const qr = await tx.pickupQR.findUnique({
        where: { token },
        include: {
          order: { include: { items: { include: { menuItem: { select: { name: true } } } } } },
        },
      });
      if (!qr || qr.order.foodPointId !== foodPointId) return { ok: false, reason: "Invalid QR code" };
      if (qr.isUsed) return { ok: false, reason: "QR code already used" };
      if (qr.expiresAt < new Date()) return { ok: false, reason: "QR code expired" };
      if (qr.order.status !== "READY")
        return { ok: false, reason: `Order is not ready yet (status ${qr.order.status})` };

      // single use: only the first scan can flip isUsed from false to true
      const used = await tx.pickupQR.updateMany({
        where: { id: qr.id, isUsed: false },
        data: { isUsed: true },
      });
      if (used.count === 0) return { ok: false, reason: "QR code already used" };

      await tx.order.update({ where: { id: qr.orderId }, data: { status: "PICKED_UP" } });
      return {
        ok: true,
        reason: "Hand over the order",
        orderId: qr.orderId,
        items: qr.order.items.map((i) => `${i.quantity}x ${i.menuItem.name}`),
      };
    });

    res.status(result.ok ? 200 : 422).json(result);
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Stock management ----------
function todayMenuDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

staffRouter.get("/staff/menu", requireAuth("STAFF"), async (req, res) => {
  try {
    const foodPointId = await staffFoodPoint((req as any).user.id);
    const items = await prisma.menuItem.findMany({
      where: { foodPointId, menuDate: todayMenuDate() },
      select: { id: true, name: true, stockQty: true },
      orderBy: { name: "asc" },
    });
    res.json(items);
  } catch (e) {
    fail(res, e);
  }
});

const stockSchema = z.object({ delta: z.number().int().min(-50).max(50) });

// change stock by +/- delta (safe even if a customer orders at the same moment)
staffRouter.patch("/staff/menu/:id/stock", requireAuth("STAFF"), async (req, res) => {
  const parsed = stockSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const { delta } = parsed.data;
  try {
    const foodPointId = await staffFoodPoint((req as any).user.id);
    const changed = await prisma.menuItem.updateMany({
      where: {
        id: Number(req.params.id),
        foodPointId,
        ...(delta < 0 ? { stockQty: { gte: -delta } } : {}),
      },
      data: { stockQty: { increment: delta } },
    });
    if (changed.count === 0) throw new HttpError(409, "Item not found or stock cannot go below zero");
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

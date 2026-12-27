import { Router, Response } from "express";
import { z } from "zod";
import { Prisma, OrderStatus } from "@prisma/client";
import { randomBytes } from "crypto";
import { prisma } from "./db";
import { requireAuth } from "./auth";

export const ordersRouter = Router();

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function fail(res: Response, e: unknown) {
  if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
  console.error(e);
  res.status(500).json({ error: "Server error" });
}

// ---------- Today's pickup slots with crowd level ----------
ordersRouter.get("/food-points/:id/slots", async (req, res) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  const slots = await prisma.timeSlot.findMany({
    where: { foodPointId: Number(req.params.id), startTime: { gte: start, lt: end } },
    orderBy: { startTime: "asc" },
  });

  res.json(
    slots.map((s) => {
      const ratio = s.bookedCount / s.capacity;
      const load = ratio >= 1 ? "FULL" : ratio >= 0.65 ? "BUSY" : "QUIET";
      return { ...s, remaining: s.capacity - s.bookedCount, load };
    })
  );
});

// ---------- Place an order ----------
const orderSchema = z.object({
  foodPointId: z.number().int().positive(),
  timeSlotId: z.number().int().positive(),
  items: z
    .array(
      z.object({
        menuItemId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(10),
      })
    )
    .min(1)
    .max(20),
});

ordersRouter.post("/orders", requireAuth("CUSTOMER"), async (req, res) => {
  const parsed = orderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const { foodPointId, timeSlotId, items } = parsed.data;
  const userId = (req as any).user.id as number;

  // merge duplicate lines of the same menu item
  const qtyById = new Map<number, number>();
  for (const i of items) qtyById.set(i.menuItemId, (qtyById.get(i.menuItemId) ?? 0) + i.quantity);

  try {
    const order = await prisma.$transaction(async (tx) => {
      const slot = await tx.timeSlot.findUnique({ where: { id: timeSlotId } });
      if (!slot || slot.foodPointId !== foodPointId)
        throw new HttpError(404, "Pickup slot not found for this food point");

      // reserve one place in the slot (only succeeds if the slot is not full)
      const reserved = await tx.timeSlot.updateMany({
        where: { id: timeSlotId, bookedCount: { lt: slot.capacity } },
        data: { bookedCount: { increment: 1 } },
      });
      if (reserved.count === 0) throw new HttpError(409, "This pickup slot is full");

      const menuItems = await tx.menuItem.findMany({
        where: { id: { in: [...qtyById.keys()] }, foodPointId },
      });
      if (menuItems.length !== qtyById.size)
        throw new HttpError(404, "One or more menu items were not found at this food point");

      // reduce stock (only succeeds if enough portions are left) and add up the price
      let total = new Prisma.Decimal(0);
      for (const m of menuItems) {
        const q = qtyById.get(m.id)!;
        const dec = await tx.menuItem.updateMany({
          where: { id: m.id, stockQty: { gte: q } },
          data: { stockQty: { decrement: q } },
        });
        if (dec.count === 0) throw new HttpError(409, `Not enough stock for ${m.name}`);
        total = total.add(m.price.mul(q));
      }

      return tx.order.create({
        data: {
          userId,
          foodPointId,
          timeSlotId,
          totalPrice: total,
          items: {
            create: menuItems.map((m) => ({
              menuItemId: m.id,
              quantity: qtyById.get(m.id)!,
              unitPrice: m.price,
            })),
          },
        },
        include: { items: { include: { menuItem: { select: { name: true } } } }, timeSlot: true },
      });
    });
    res.status(201).json(order);
  } catch (e) {
    fail(res, e);
  }
});

// ---------- My orders ----------
ordersRouter.get("/orders/my", requireAuth("CUSTOMER"), async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { userId: (req as any).user.id },
    orderBy: { createdAt: "desc" },
    include: {
      items: { include: { menuItem: { select: { name: true } } } },
      timeSlot: true,
      payment: true,
    },
  });
  res.json(orders);
});

// ---------- Cancel an order (only before preparation starts) ----------
const CANCELLABLE: OrderStatus[] = ["PLACED", "PAID", "RECEIVED"];

ordersRouter.post("/orders/:id/cancel", requireAuth("CUSTOMER"), async (req, res) => {
  const id = Number(req.params.id);
  const userId = (req as any).user.id as number;

  try {
    const cancelled = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: { items: true, payment: true },
      });
      if (!order || order.userId !== userId) throw new HttpError(404, "Order not found");

      // the status guard makes sure the order can only be cancelled once
      const changed = await tx.order.updateMany({
        where: { id, status: { in: CANCELLABLE } },
        data: { status: "CANCELLED" },
      });
      if (changed.count === 0)
        throw new HttpError(409, `An order with status ${order.status} cannot be cancelled`);

      for (const it of order.items) {
        await tx.menuItem.update({
          where: { id: it.menuItemId },
          data: { stockQty: { increment: it.quantity } },
        });
      }
      await tx.timeSlot.update({
        where: { id: order.timeSlotId },
        data: { bookedCount: { decrement: 1 } },
      });
      if (order.payment) {
        await tx.payment.update({ where: { id: order.payment.id }, data: { status: "REFUNDED" } });
      }
      return tx.order.findUnique({ where: { id } });
    });
    res.json(cancelled);
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Simulated payment ----------
const paySchema = z.object({
  method: z.enum(["CARD", "WALLET"]),
  cardNumber: z.string().regex(/^\d{12,19}$/).optional(),
});

ordersRouter.post("/orders/:id/pay", requireAuth("CUSTOMER"), async (req, res) => {
  const parsed = paySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  const { method, cardNumber } = parsed.data;
  if (method === "CARD" && !cardNumber)
    return res.status(400).json({ error: "cardNumber is required for card payments" });

  const id = Number(req.params.id);
  const userId = (req as any).user.id as number;

  // simulated gateway: wallet always works, card numbers ending in 0002 are declined (like a test card)
  // the card number is only used for this decision and is never stored
  const approved = method === "WALLET" || !cardNumber!.endsWith("0002");

  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: { items: true, timeSlot: true },
      });
      if (!order || order.userId !== userId) throw new HttpError(404, "Order not found");

      // only a PLACED order can be paid, and only once
      const locked = await tx.order.updateMany({
        where: { id, status: "PLACED" },
        data: { status: approved ? "RECEIVED" : "CANCELLED" },
      });
      if (locked.count === 0)
        throw new HttpError(409, `An order with status ${order.status} cannot be paid`);

      if (!approved) {
        // payment failed: record it and release the stock and the slot place
        await tx.payment.create({
          data: { orderId: id, amount: order.totalPrice, method, status: "DECLINED" },
        });
        for (const it of order.items) {
          await tx.menuItem.update({
            where: { id: it.menuItemId },
            data: { stockQty: { increment: it.quantity } },
          });
        }
        await tx.timeSlot.update({
          where: { id: order.timeSlotId },
          data: { bookedCount: { decrement: 1 } },
        });
        return { approved: false as const };
      }

      await tx.payment.create({
        data: { orderId: id, amount: order.totalPrice, method, status: "APPROVED" },
      });
      const qr = await tx.pickupQR.create({
        data: {
          orderId: id,
          token: randomBytes(24).toString("hex"),
          expiresAt: new Date(order.timeSlot.endTime.getTime() + 20 * 60 * 1000),
        },
      });
      return { approved: true as const, token: qr.token, expiresAt: qr.expiresAt };
    });

    if (!result.approved)
      return res.status(402).json({ error: "Payment declined", orderStatus: "CANCELLED" });
    res.json({ status: "RECEIVED", qrToken: result.token, qrExpiresAt: result.expiresAt });
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Get the QR token of my order ----------
ordersRouter.get("/orders/:id/qr", requireAuth("CUSTOMER"), async (req, res) => {
  const qr = await prisma.pickupQR.findFirst({
    where: { orderId: Number(req.params.id), order: { userId: (req as any).user.id } },
  });
  if (!qr) return res.status(404).json({ error: "No QR code for this order" });
  res.json({ token: qr.token, expiresAt: qr.expiresAt, isUsed: qr.isUsed });
});

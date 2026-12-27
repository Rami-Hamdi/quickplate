import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { requireAuth } from "./auth";
import { HttpError, fail } from "./orders";

export const adminRouter = Router();

function todayMenuDate() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

// ---------- Accounts ----------
adminRouter.get("/admin/users", requireAuth("ADMIN"), async (_req, res) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      customerType: true,
      foodPointId: true,
      foodPoint: { select: { name: true } },
    },
    orderBy: [{ role: "desc" }, { id: "asc" }],
    take: 100,
  });
  res.json(users);
});

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(["STAFF", "MANAGER", "CUSTOMER"]),
  foodPointId: z.number().int().positive().optional(),
});

adminRouter.post("/admin/users", requireAuth("ADMIN"), async (req, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please check the form fields" });
  const { name, email, password, role, foodPointId } = parsed.data;
  try {
    if (role === "STAFF" && !foodPointId) throw new HttpError(400, "Choose a food point for the staff account");
    if (await prisma.user.findUnique({ where: { email } })) throw new HttpError(409, "Email already used");
    const user = await prisma.user.create({
      data: {
        name,
        email,
        role,
        passwordHash: await bcrypt.hash(password, 10),
        foodPointId: role === "STAFF" ? foodPointId : null,
        customerType: role === "CUSTOMER" ? "STUDENT" : null,
      },
      select: { id: true, name: true, email: true, role: true },
    });
    res.status(201).json(user);
  } catch (e) {
    fail(res, e);
  }
});

adminRouter.delete("/admin/users/:id", requireAuth("ADMIN"), async (req, res) => {
  const id = Number(req.params.id);
  try {
    if (id === (req as any).user.id) throw new HttpError(409, "You cannot delete your own account");
    const u = await prisma.user.findUnique({
      where: { id },
      include: { _count: { select: { orders: true, reviews: true } } },
    });
    if (!u) throw new HttpError(404, "Account not found");
    if (u.role === "ADMIN") throw new HttpError(409, "Administrator accounts cannot be deleted");
    if (u._count.orders > 0 || u._count.reviews > 0)
      throw new HttpError(409, "This account has orders or reviews and cannot be deleted");
    await prisma.user.delete({ where: { id } });
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Today's menus ----------
adminRouter.get("/admin/menu", requireAuth("ADMIN"), async (_req, res) => {
  const items = await prisma.menuItem.findMany({
    where: { menuDate: todayMenuDate() },
    include: { allergens: true, foodPoint: { select: { name: true } } },
    orderBy: [{ foodPointId: "asc" }, { name: "asc" }],
  });
  res.json(items);
});

const createMenuSchema = z.object({
  foodPointId: z.number().int().positive(),
  name: z.string().min(2).max(60),
  price: z.number().positive().max(10000),
  calories: z.number().int().min(0).max(5000),
  stockQty: z.number().int().min(0).max(1000),
  allergens: z.array(z.string().min(2).max(30)).max(10).default([]),
});

adminRouter.post("/admin/menu", requireAuth("ADMIN"), async (req, res) => {
  const parsed = createMenuSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please check the form fields" });
  const d = parsed.data;
  try {
    if (!(await prisma.foodPoint.findUnique({ where: { id: d.foodPointId } })))
      throw new HttpError(404, "Food point not found");
    const names = [...new Set(d.allergens.map((a) => a.trim()).filter(Boolean))];
    const item = await prisma.menuItem.create({
      data: {
        foodPointId: d.foodPointId,
        name: d.name.trim(),
        price: d.price,
        calories: d.calories,
        stockQty: d.stockQty,
        menuDate: todayMenuDate(),
        allergens: { connectOrCreate: names.map((n) => ({ where: { name: n }, create: { name: n } })) },
      },
      include: { allergens: true },
    });
    res.status(201).json(item);
  } catch (e) {
    fail(res, e);
  }
});

const patchMenuSchema = z.object({
  price: z.number().positive().max(10000).optional(),
  calories: z.number().int().min(0).max(5000).optional(),
  stockQty: z.number().int().min(0).max(1000).optional(),
});

adminRouter.patch("/admin/menu/:id", requireAuth("ADMIN"), async (req, res) => {
  const parsed = patchMenuSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Please check the values" });
  try {
    const id = Number(req.params.id);
    if (!(await prisma.menuItem.findUnique({ where: { id } }))) throw new HttpError(404, "Menu item not found");
    res.json(await prisma.menuItem.update({ where: { id }, data: parsed.data }));
  } catch (e) {
    fail(res, e);
  }
});

adminRouter.delete("/admin/menu/:id", requireAuth("ADMIN"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const item = await prisma.menuItem.findUnique({
      where: { id },
      include: { _count: { select: { orderItems: true, reviews: true } } },
    });
    if (!item) throw new HttpError(404, "Menu item not found");
    if (item._count.orderItems > 0 || item._count.reviews > 0)
      throw new HttpError(409, "This meal already has orders or reviews. Set its stock to 0 instead.");
    await prisma.menuItem.delete({ where: { id } });
    res.json({ ok: true });
  } catch (e) {
    fail(res, e);
  }
});

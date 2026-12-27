import "dotenv/config";
import { prisma } from "../src/db";

const BASE = "http://localhost:4000/api";

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
}

let customer = "";
let staff = "";
let admin = "";
let fp = 0;
let items: any[] = [];
const createdOrders: number[] = [];

const slotsList = async () => (await call(`/food-points/${fp}/slots`)).data as any[];
const menu = async () => (await call(`/food-points/${fp}/menu`)).data as any[];
const stockOf = async (id: number) => (await menu()).find((i) => i.id === id).stockQty as number;
const freeSlot = async () => (await slotsList()).sort((a, b) => b.remaining - a.remaining)[0];

async function order(slotId: number, menuItemId: number, quantity: number) {
  const r = await call("/orders", {
    method: "POST",
    token: customer,
    body: { foodPointId: fp, timeSlotId: slotId, items: [{ menuItemId, quantity }] },
  });
  if (r.status === 201) createdOrders.push(r.data.id);
  return r;
}
const pay = (id: number, body: unknown) =>
  call(`/orders/${id}/pay`, { method: "POST", token: customer, body });

beforeAll(async () => {
  const email = `test${Date.now()}@test.com`;
  const reg = await call("/auth/register", {
    method: "POST",
    body: { name: "Test User", email, password: "123456", customerType: "STUDENT" },
  });
  customer = reg.data.token;
  staff = (await call("/auth/login", { method: "POST", body: { email: "staff@test.com", password: "123456" } })).data.token;
  admin = (await call("/auth/login", { method: "POST", body: { email: "admin@test.com", password: "123456" } })).data.token;
  const fps = (await call("/food-points")).data as any[];
  fp = fps[0].id;
  items = await menu();
});

afterAll(async () => {
  // cancel the test orders that can still be cancelled so stock and slots are released again
  for (const id of createdOrders) await call(`/orders/${id}/cancel`, { method: "POST", token: customer });
  await prisma.$disconnect();
});

describe("authentication and roles", () => {
  test("a new customer can register and read their profile", async () => {
    const me = await call("/me", { token: customer });
    expect(me.status).toBe(200);
    expect(me.data.role).toBe("CUSTOMER");
  });

  test("a wrong password is rejected", async () => {
    const r = await call("/auth/login", { method: "POST", body: { email: "staff@test.com", password: "wrong" } });
    expect(r.status).toBe(401);
  });

  test("protected routes need a token", async () => {
    expect((await call("/orders/my")).status).toBe(401);
  });

  test("roles are enforced: customers cannot use the staff queue, staff cannot order", async () => {
    expect((await call("/staff/orders", { token: customer })).status).toBe(403);
    const slot = await freeSlot();
    const r = await call("/orders", {
      method: "POST",
      token: staff,
      body: { foodPointId: fp, timeSlotId: slot.id, items: [{ menuItemId: items[0].id, quantity: 1 }] },
    });
    expect(r.status).toBe(403);
  });
});

describe("menu and pickup slots", () => {
  test("today's menu lists meals with availability", () => {
    expect(items.length).toBeGreaterThan(0);
    expect(typeof items[0].available).toBe("boolean");
  });

  test("pickup slots show a crowd level", async () => {
    const slots = await slotsList();
    expect(slots.length).toBeGreaterThan(0);
    expect(["QUIET", "BUSY", "FULL"]).toContain(slots[0].load);
  });

  test("every food point shows a live crowd level", async () => {
    const list = (await call("/food-points")).data as any[];
    expect(list.length).toBeGreaterThanOrEqual(2);
    for (const f of list) expect(["LOW", "MEDIUM", "HIGH"]).toContain(f.crowdLevel);
  });
});

describe("pre-ordering rules", () => {
  test("an order reduces stock and books a slot, and cancelling restores both", async () => {
    const item = items[0];
    const slot = await freeSlot();
    const stockBefore = await stockOf(item.id);

    const r = await order(slot.id, item.id, 2);
    expect(r.status).toBe(201);
    expect(r.data.status).toBe("PLACED");
    expect(Number(r.data.totalPrice)).toBe(Number(item.price) * 2);
    expect(await stockOf(item.id)).toBe(stockBefore - 2);
    expect((await slotsList()).find((s) => s.id === slot.id).bookedCount).toBe(slot.bookedCount + 1);

    const c = await call(`/orders/${r.data.id}/cancel`, { method: "POST", token: customer });
    expect(c.status).toBe(200);
    expect(c.data.status).toBe("CANCELLED");
    expect(await stockOf(item.id)).toBe(stockBefore);
    expect((await slotsList()).find((s) => s.id === slot.id).bookedCount).toBe(slot.bookedCount);

    const again = await call(`/orders/${r.data.id}/cancel`, { method: "POST", token: customer });
    expect(again.status).toBe(409); // an order can only be cancelled once
  });

  test("an order is refused when there is not enough stock, and nothing is left reserved", async () => {
    const item = items.find((i) => i.name === "Rice Pudding") ?? items[items.length - 1];
    const slot = await freeSlot();
    let stock = await stockOf(item.id);
    while (stock >= 10) {
      expect((await order(slot.id, item.id, 10)).status).toBe(201);
      stock -= 10;
    }
    const bookedBefore = (await slotsList()).find((s) => s.id === slot.id).bookedCount;
    const tooMany = await order(slot.id, item.id, 10);
    expect(tooMany.status).toBe(409);
    expect(tooMany.data.error).toMatch(/Not enough stock/);
    // the failed order must not keep a place in the slot (the transaction is rolled back)
    expect((await slotsList()).find((s) => s.id === slot.id).bookedCount).toBe(bookedBefore);
  });

  test("a full slot refuses new orders", async () => {
    const item = items.find((i) => i.name === "Lentil Soup") ?? items[0];
    const slots = (await slotsList()).filter((s) => s.remaining > 0).sort((a, b) => a.remaining - b.remaining);
    const slot = slots[0];
    for (let i = 0; i < slot.remaining; i++) expect((await order(slot.id, item.id, 1)).status).toBe(201);
    const extra = await order(slot.id, item.id, 1);
    expect(extra.status).toBe(409);
    expect(extra.data.error).toMatch(/full/);
    expect((await slotsList()).find((s) => s.id === slot.id).load).toBe("FULL");
  });
});

describe("payment, pickup and ratings", () => {
  test("a wallet payment confirms the order and returns a QR token, and cannot be repeated", async () => {
    const slot = await freeSlot();
    const o = await order(slot.id, items[0].id, 1);
    const p = await pay(o.data.id, { method: "WALLET" });
    expect(p.status).toBe(200);
    expect(p.data.status).toBe("RECEIVED");
    expect(p.data.qrToken.length).toBeGreaterThan(20);
    expect((await pay(o.data.id, { method: "WALLET" })).status).toBe(409);
  });

  test("a declined card cancels the order and releases the stock", async () => {
    const item = items[0];
    const slot = await freeSlot();
    const stockBefore = await stockOf(item.id);
    const o = await order(slot.id, item.id, 1);
    const p = await pay(o.data.id, { method: "CARD", cardNumber: "4000000000000002" });
    expect(p.status).toBe(402);
    expect(await stockOf(item.id)).toBe(stockBefore);
  });

  let pickedItemId = 0;

  test("the QR code works once, and only when the order is ready", async () => {
    const item = items[0];
    pickedItemId = item.id;
    const slot = await freeSlot();
    const o = await order(slot.id, item.id, 1);
    const token = (await pay(o.data.id, { method: "WALLET" })).data.qrToken as string;
    // slots may be in the past on the machine running the tests, so move this code's expiry forward
    await prisma.pickupQR.update({ where: { token }, data: { expiresAt: new Date(Date.now() + 3600_000) } });

    const validate = (t: string) => call("/staff/pickup/validate", { method: "POST", token: staff, body: { token: t } });
    const move = (status: string) =>
      call(`/staff/orders/${o.data.id}/status`, { method: "PATCH", token: staff, body: { status } });

    const early = await validate(token);
    expect(early.status).toBe(422);
    expect(early.data.reason).toMatch(/not ready/);

    expect((await move("PREPARING")).status).toBe(200);
    expect((await move("READY")).status).toBe(200);

    const ok = await validate(token);
    expect(ok.status).toBe(200);
    expect(ok.data.ok).toBe(true);

    const again = await validate(token);
    expect(again.status).toBe(422);
    expect(again.data.reason).toMatch(/already used/);

    const fake = await validate("not-a-real-code");
    expect(fake.status).toBe(422);
    expect(fake.data.reason).toMatch(/Invalid/);
  });

  test("a meal can be rated after pickup, with a rating from 1 to 5", async () => {
    const good = await call("/reviews", { method: "POST", token: customer, body: { menuItemId: pickedItemId, rating: 5 } });
    expect([200, 201]).toContain(good.status);
    const bad = await call("/reviews", { method: "POST", token: customer, body: { menuItemId: pickedItemId, rating: 6 } });
    expect(bad.status).toBe(400);
  });

  test("a meal that was not picked up cannot be rated", async () => {
    const other = items.find((i) => i.id !== pickedItemId);
    const r = await call("/reviews", { method: "POST", token: customer, body: { menuItemId: other.id, rating: 4 } });
    expect(r.status).toBe(403);
  });
});

describe("administration", () => {
  test("admin routes are only open to administrators", async () => {
    expect((await call("/admin/users", { token: customer })).status).toBe(403);
    expect((await call("/admin/users", { token: staff })).status).toBe(403);
    expect((await call("/admin/users", { token: admin })).status).toBe(200);
  });

  test("an administrator can add a meal to today's menu, and customers see it", async () => {
    const name = `Test Meal ${Date.now()}`;
    const created = await call("/admin/menu", {
      method: "POST",
      token: admin,
      body: { foodPointId: fp, name, price: 42.5, calories: 300, stockQty: 5, allergens: ["Nuts"] },
    });
    expect(created.status).toBe(201);
    const listed = (await menu()).find((i) => i.name === name);
    expect(listed).toBeDefined();
    expect(listed.allergens.map((a: any) => a.name)).toContain("Nuts");
    expect((await call(`/admin/menu/${created.data.id}`, { method: "DELETE", token: admin })).status).toBe(200);
  });

  test("an administrator can create a staff account that can log in", async () => {
    const email = `staff${Date.now()}@test.com`;
    const created = await call("/admin/users", {
      method: "POST",
      token: admin,
      body: { name: "New Staff", email, password: "123456", role: "STAFF", foodPointId: fp },
    });
    expect(created.status).toBe(201);
    const login = await call("/auth/login", { method: "POST", body: { email, password: "123456" } });
    expect(login.data.role).toBe("STAFF");
    expect((await call(`/admin/users/${created.data.id}`, { method: "DELETE", token: admin })).status).toBe(200);
  });

  test("a staff account must be assigned to a food point", async () => {
    const r = await call("/admin/users", {
      method: "POST",
      token: admin,
      body: { name: "No Food Point", email: `nofp${Date.now()}@test.com`, password: "123456", role: "STAFF" },
    });
    expect(r.status).toBe(400);
  });
});

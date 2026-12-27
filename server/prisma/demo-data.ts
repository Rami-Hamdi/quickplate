import { PrismaClient, OrderStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

const prisma = new PrismaClient();
const rnd = (a: number, b: number) => Math.floor(Math.random() * (b - a + 1)) + a;

// how many orders to create per food point (in the order the seed creates them)
const PLAN = [
  { today: [80, 88], past: [45, 65] }, // Main Cafeteria: busy
  { today: [50, 56], past: [25, 40] }, // Campus Cafe: medium
];

async function main() {
  const foodPoints = await prisma.foodPoint.findMany({ orderBy: { id: "asc" } });
  if (foodPoints.length === 0) throw new Error("Run npm run seed first");

  const passwordHash = await bcrypt.hash("123456", 10);
  const user = await prisma.user.upsert({
    where: { email: "demo@test.com" },
    update: {},
    create: { name: "Demo Student", email: "demo@test.com", passwordHash, customerType: "STUDENT" },
  });

  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  for (const [index, fp] of foodPoints.entries()) {
    const plan = PLAN[index] ?? PLAN[PLAN.length - 1];
    const slots = await prisma.timeSlot.findMany({ where: { foodPointId: fp.id }, orderBy: { startTime: "asc" } });
    const items = await prisma.menuItem.findMany({ where: { foodPointId: fp.id } });
    if (slots.length === 0 || items.length === 0) continue;

    // the next slots are the busiest, then it gets quieter
    const pool: number[] = [];
    slots.forEach((_, i) => {
      for (let k = 0; k < 1 + Math.max(0, 5 - Math.abs(i - 2)); k++) pool.push(i);
    });

    const booked = new Map<number, number>();
    for (let back = 6; back >= 0; back--) {
      const range = back === 0 ? plan.today : plan.past;
      const n = rnd(range[0], range[1]);

      for (let k = 0; k < n; k++) {
        let idx = pool[rnd(0, pool.length - 1)];
        if (back === 0) {
          // keep today's slots below their capacity
          for (let t = 0; t < 60 && (booked.get(slots[idx].id) ?? 0) >= slots[idx].capacity - 1; t++)
            idx = pool[rnd(0, pool.length - 1)];
        }
        const slot = slots[idx];
        const chosen = [...items].sort(() => Math.random() - 0.5).slice(0, rnd(1, 3));
        const lines = chosen.map((m) => ({ menuItemId: m.id, quantity: rnd(1, 2), unitPrice: m.price }));
        const total = chosen.reduce((s, m, i) => s + Number(m.price) * lines[i].quantity, 0);
        // food waste goes down during the week (14% of meals not collected 6 days ago, 5% today)
        const expiredShare = 0.14 - 0.015 * (6 - back);
        const r = Math.random();
        const status: OrderStatus = r < 0.06 ? "CANCELLED" : r < 0.06 + expiredShare ? "EXPIRED" : "PICKED_UP";

        let createdAt: Date;
        if (back === 0) {
          createdAt = new Date(Math.max(dayStart.getTime(), Date.now() - rnd(5, 180) * 60000));
        } else {
          const day = new Date(dayStart);
          day.setDate(day.getDate() - back);
          createdAt = new Date(day.getTime() + (11 * 60 + rnd(0, 150)) * 60000);
        }

        await prisma.order.create({
          data: {
            userId: user.id,
            foodPointId: fp.id,
            timeSlotId: slot.id,
            status,
            totalPrice: total,
            createdAt,
            items: { create: lines },
            ...(status !== "CANCELLED"
              ? {
                  payment: { create: { amount: total, method: "WALLET", status: "APPROVED", paidAt: createdAt } },
                  pickupQR: {
                    create: {
                      token: randomBytes(24).toString("hex"),
                      expiresAt: new Date(Date.now() + 3 * 3600_000),
                      isUsed: status === "PICKED_UP",
                    },
                  },
                }
              : {}),
          },
        });
        if (back === 0 && status !== "CANCELLED") booked.set(slot.id, (booked.get(slot.id) ?? 0) + 1);
      }
    }

    for (const s of slots) {
      await prisma.timeSlot.update({ where: { id: s.id }, data: { bookedCount: booked.get(s.id) ?? 0 } });
    }

    const bias: Record<string, [number, number]> = {
      "Lentil Soup": [4, 5],
      "Grilled Chicken Plate": [4, 5],
      "Veggie Wrap": [3, 5],
      "Rice Pudding": [2, 4],
      "Chicken Sandwich": [4, 5],
      "Fresh Salad": [3, 5],
      Cheesecake: [4, 5],
      "Almond Cookie": [3, 5],
    };
    for (const m of items) {
      const [lo, hi] = bias[m.name] ?? [3, 5];
      for (let k = 0, c = rnd(12, 25); k < c; k++)
        await prisma.review.create({ data: { userId: user.id, menuItemId: m.id, rating: rnd(lo, hi) } });
    }
  }
  console.log("Demo data created: 7 days of orders and ratings for every food point");
}

main().finally(() => prisma.$disconnect());

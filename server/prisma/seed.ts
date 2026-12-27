import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const FOOD_POINTS = [
  {
    name: "Main Cafeteria",
    location: "Block A, ground floor",
    openTime: "08:00",
    closeTime: "17:00",
    items: [
      { name: "Grilled Chicken Plate", price: 95, calories: 520, stockQty: 40, a: ["Gluten"] },
      { name: "Lentil Soup", price: 40, calories: 210, stockQty: 60, a: [] as string[] },
      { name: "Veggie Wrap", price: 70, calories: 380, stockQty: 30, a: ["Gluten", "Sesame"] },
      { name: "Rice Pudding", price: 35, calories: 290, stockQty: 25, a: ["Milk"] },
    ],
  },
  {
    name: "Campus Cafe",
    location: "Library building, first floor",
    openTime: "08:00",
    closeTime: "18:00",
    items: [
      { name: "Chicken Sandwich", price: 65, calories: 450, stockQty: 30, a: ["Gluten", "Egg"] },
      { name: "Fresh Salad", price: 50, calories: 180, stockQty: 25, a: [] as string[] },
      { name: "Cheesecake", price: 55, calories: 410, stockQty: 20, a: ["Milk", "Egg", "Gluten"] },
      { name: "Almond Cookie", price: 25, calories: 230, stockQty: 40, a: ["Nuts", "Gluten"] },
    ],
  },
];

async function main() {
  // clear old demo data so the seed can be run again
  await prisma.payment.deleteMany();
  await prisma.pickupQR.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.review.deleteMany();
  await prisma.order.deleteMany();
  await prisma.timeSlot.deleteMany();
  await prisma.menuItem.deleteMany();
  await prisma.allergen.deleteMany();
  await prisma.foodPoint.deleteMany();

  const allergens: Record<string, { id: number }> = {};
  for (const n of ["Gluten", "Milk", "Sesame", "Nuts", "Egg"]) {
    allergens[n] = await prisma.allergen.create({ data: { name: n } });
  }

  const now = new Date();
  // today's menus are stored as a plain date (UTC midnight of the local date)
  const menuDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  // pickup slots: 12 slots of 10 minutes, starting at the next full 10 minutes, so the demo works at any hour
  const first = new Date(now);
  first.setSeconds(0, 0);
  first.setMinutes(Math.ceil((now.getMinutes() + 1) / 10) * 10);

  const created: { id: number; name: string }[] = [];
  let menuCount = 0;
  for (const f of FOOD_POINTS) {
    const fp = await prisma.foodPoint.create({
      data: { name: f.name, location: f.location, openTime: f.openTime, closeTime: f.closeTime },
    });
    created.push(fp);
    for (const i of f.items) {
      await prisma.menuItem.create({
        data: {
          foodPointId: fp.id,
          name: i.name,
          price: i.price,
          calories: i.calories,
          stockQty: i.stockQty,
          menuDate,
          allergens: { connect: i.a.map((n) => ({ id: allergens[n].id })) },
        },
      });
      menuCount++;
    }
    for (let k = 0; k < 12; k++) {
      const start = new Date(first.getTime() + k * 10 * 60000);
      const end = new Date(start.getTime() + 10 * 60000);
      await prisma.timeSlot.create({
        data: { foodPointId: fp.id, startTime: start, endTime: end, capacity: 20 },
      });
    }
  }

  // demo accounts (password 123456); existing accounts are kept
  const passwordHash = await bcrypt.hash("123456", 10);
  const accounts = [
    { email: "admin@test.com", name: "Admin", role: "ADMIN" as const, foodPointId: null as number | null },
    { email: "manager@test.com", name: "Manager", role: "MANAGER" as const, foodPointId: null as number | null },
    { email: "staff@test.com", name: "Aylin K.", role: "STAFF" as const, foodPointId: created[0].id },
    { email: "staff2@test.com", name: "Burak S.", role: "STAFF" as const, foodPointId: created[1].id },
  ];
  for (const a of accounts) {
    await prisma.user.upsert({
      where: { email: a.email },
      update: { role: a.role, foodPointId: a.foodPointId },
      create: { email: a.email, name: a.name, role: a.role, foodPointId: a.foodPointId, passwordHash },
    });
  }
  await prisma.user.upsert({
    where: { email: "a@test.com" },
    update: {},
    create: { email: "a@test.com", name: "Rami", role: "CUSTOMER", customerType: "STUDENT", passwordHash },
  });

  console.log(
    `Seed done: ${created.length} food points, ${menuCount} menu items, ${created.length * 12} pickup slots (first slot ${first.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`
  );
}

main().finally(() => prisma.$disconnect());

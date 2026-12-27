import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("123456", 10);
  await prisma.user.upsert({
    where: { email: "manager@test.com" },
    update: { role: "MANAGER" },
    create: { name: "Manager", email: "manager@test.com", passwordHash, role: "MANAGER" },
  });
  console.log("Manager account ready: manager@test.com / 123456");
}
main().finally(() => prisma.$disconnect());
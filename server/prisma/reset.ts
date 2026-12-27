import { execSync } from "child_process";

// one command that gives a clean demo: fresh menus and pickup slots, plus a week of orders and ratings
execSync("npx tsx prisma/seed.ts", { stdio: "inherit" });
execSync("npx tsx prisma/demo-data.ts", { stdio: "inherit" });

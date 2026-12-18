import { PrismaClient } from "@prisma/client";
import { seed } from "../src/server/dna/seed";
const db = new PrismaClient();
seed(db, process.argv.includes("--write"))
  .then(console.log)
  .catch(() => {
    console.error("Assessment import failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

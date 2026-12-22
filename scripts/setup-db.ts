// npm run db:setup  -> create tables + first users.   npm run db:reset -> wipe embedded database first.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/db";
import { migrateDb, seedUsers, DEMO_PASSWORD } from "../src/db/setup";

function loadEnv() {
  const f = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

async function main() {
  loadEnv();
  if (process.argv.includes("--reset")) {
    if (process.env.DATABASE_URL) throw new Error("--reset only wipes the embedded database. Drop your PostgreSQL database by hand.");
    fs.rmSync(path.resolve("data/pgdata"), { recursive: true, force: true });
    console.log("Embedded database wiped.");
  }
  const db = await getDb();
  await migrateDb(db, process.env.DATABASE_URL ? "pg" : "pglite");
  console.log("Tables ready.");
  const demo = process.env.DEMO_MODE === "true";
  const n = await seedUsers(db, { demo, adminEmail: process.env.ADMIN_EMAIL, adminPassword: process.env.ADMIN_PASSWORD });
  if (n) console.log(demo ? `Created ${n} demo users (password: ${DEMO_PASSWORD}).` : `Created administrator ${process.env.ADMIN_EMAIL ?? "admin@firm.local"}.`);
  else console.log("Users already exist – nothing seeded.");
  process.exit(0);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });

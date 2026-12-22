import path from "node:path";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import type { DB } from "./index";
import * as schema from "./schema";
import type { Role } from "@/lib/roles";

export const DEMO_PASSWORD = "firm-demo-2026";

export const DEMO_USERS: { name: string; email: string; roles: Role[]; buCode?: string }[] = [
  { name: "FP&A Team", email: "fpna@firm.local", roles: ["FPNA"] },
  { name: "Domestic Sales", email: "sales@firm.local", roles: ["SALES"] },
  { name: "Maintenance Team", email: "maintenance@firm.local", roles: ["MAINTENANCE"] },
  { name: "Strategy Team", email: "strategy@firm.local", roles: ["STRATEGY"] },
  { name: "SFRPL", email: "bu1@firm.local", roles: ["BU"], buCode: "BU1" },
  { name: "Botswana", email: "bu2@firm.local", roles: ["BU"], buCode: "BU2" },
  { name: "SMME", email: "bu3@firm.local", roles: ["BU"], buCode: "BU3" },
  { name: "Marketing Team", email: "marketing@firm.local", roles: ["MARKETING"] },
  { name: "Insurance Team", email: "insurance@firm.local", roles: ["INSURANCE"] },
  { name: "Treasury", email: "treasury@firm.local", roles: ["TREASURY"] },
  { name: "Crane Sales Team", email: "crane-sales@firm.local", roles: ["CRANE_SALES"] },
  { name: "SCM Team", email: "scm@firm.local", roles: ["SCM"] },
  { name: "SCM Head", email: "scm-head@firm.local", roles: ["SCM_HEAD"] },
  { name: "CBO", email: "cbo@firm.local", roles: ["CBO"] },
  { name: "CSO", email: "cso@firm.local", roles: ["CSO"] },
  { name: "MD", email: "md@firm.local", roles: ["MD"] },
  { name: "CEO", email: "ceo@firm.local", roles: ["CEO"] },
  { name: "Administrator", email: "admin@firm.local", roles: ["ADMIN"] },
];

export async function migrateDb(db: DB, kind: "pglite" | "pg") {
  const folder = path.resolve(process.cwd(), "drizzle");
  if (kind === "pglite") {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(db as any, { migrationsFolder: folder });
  } else {
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(db as any, { migrationsFolder: folder });
  }
}

export async function seedUsers(db: DB, opts: { demo: boolean; adminEmail?: string; adminPassword?: string }) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.users);
  if (Number(n) > 0) return 0;
  const list = opts.demo
    ? DEMO_USERS
    : [{ name: "Administrator", email: (opts.adminEmail ?? "admin@firm.local").toLowerCase(), roles: ["ADMIN" as Role] }];
  const pw = opts.demo ? DEMO_PASSWORD : opts.adminPassword;
  if (!pw || pw.length < 10) throw new Error("Set ADMIN_PASSWORD (10+ characters) to create the first administrator.");
  const hash = await bcrypt.hash(pw, 10);
  for (const u of list) {
    const [row] = await db.insert(schema.users).values({ name: u.name, email: u.email, passwordHash: hash, buCode: (u as { buCode?: string }).buCode ?? null }).returning();
    await db.insert(schema.userRoles).values(u.roles.map((role) => ({ userId: row.id, role })));
  }
  return list.length;
}

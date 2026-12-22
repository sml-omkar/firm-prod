import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { setDb, schema, type DB } from "@/db";
import { migrateDb, seedUsers } from "@/db/setup";
import type { Actor } from "@/lib/actor";
import type { Role } from "@/lib/roles";
import { COLUMNS } from "@/lib/importer";

export async function freshDb(): Promise<DB> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as DB;
  await migrateDb(db, "pglite");
  await seedUsers(db, { demo: true });
  setDb(db);
  return db;
}

export async function as(db: DB, role: Role, bu?: string): Promise<Actor> {
  const users = await db.select().from(schema.users);
  const roles = await db.select().from(schema.userRoles);
  const u = users.find((x) => roles.some((r) => r.userId === x.id && r.role === role) && (!bu || x.buCode === bu))!;
  return { id: u.id, name: u.name, email: u.email, roles: [role], role, buCode: u.buCode };
}

type Row = Partial<Record<(typeof COLUMNS)[number]["key"], string | number>>;
export async function workbook(rows: Row[]): Promise<{ name: string; bytes: Buffer }> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fleet");
  ws.addRow(COLUMNS.map((c) => c.header));
  for (const r of rows) ws.addRow(COLUMNS.map((c) => r[c.key] ?? ""));
  return { name: "fleet.xlsx", bytes: Buffer.from(await wb.xlsx.writeBuffer()) };
}

const Y = new Date().getFullYear();
/** Old fleet (age 22), NRG. */
export const oldNrg = (id: string, extra: Row = {}): Row => ({ equipmentId: id, make: "Liebherr", model: "LTM 1090", craneType: "Telescopic", capacityT: 90, yom: Y - 22, yieldPct: 1.2, utilPct: 30, mpp: 2500000, wdv: 3000000, capCost: 40000000, minScrap: 1500000, maxScrap: 2000000, sapStatus: "Idle", serialNo: "S-" + id, ...extra });
/** Young RG – never enters FIRM. */
export const youngRg = (id: string): Row => ({ equipmentId: id, make: "Grove", model: "GMK 5250", craneType: "All Terrain", capacityT: 250, yom: Y - 4, yieldPct: 2.4, utilPct: 70, sapStatus: "On rent" });
/** Young NRG – needs Sales review. */
export const youngNrg = (id: string, extra: Row = {}): Row => ({ equipmentId: id, make: "SANY", model: "SCC 800", craneType: "Crawler", capacityT: 80, yom: Y - 6, yieldPct: 0.9, utilPct: 25, mpp: 4000000, wdv: 5000000, capCost: 60000000, minScrap: 2200000, maxScrap: 3000000, sapStatus: "Idle", ...extra });

export async function craneByEq(db: DB, eqId: string) {
  const r = await db.select().from(schema.cranes).where(eq(schema.cranes.equipmentId, eqId));
  return r[r.length - 1];
}

export const pdf = (name = "doc.pdf") => ({ name, bytes: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF") });
export const png = (name = "photo.png") => ({ name, bytes: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]) });
export const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const plusDays = (n: number) => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);

export const maintOk = (extra: Record<string, unknown> = {}) => ({
  deployable: true, hours: 12000, km: 50000, readingDate: today(), location: "Pune yard", state: "Maharashtra",
  locationType: "Yard", workingStatus: "Idle", loadChart: pdf("load-chart.pdf"), ...extra,
});

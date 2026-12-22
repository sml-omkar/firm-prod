// Business units: read from the database and kept in the shared BUS list (src/lib/roles.ts).
import { asc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { setBus, type Bu } from "./roles";

export async function loadBus(): Promise<Bu[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.businessUnits).orderBy(asc(schema.businessUnits.createdAt), asc(schema.businessUnits.code));
  const list = rows.map((r) => ({ code: r.code, name: r.name, country: r.country, currency: r.currency, active: r.active }));
  if (list.length) setBus(list);
  return list;
}

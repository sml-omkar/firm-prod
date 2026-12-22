// Business units: cached database reads shared with src/lib/roles.ts.
import { asc } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { setBus, type Bu } from "./roles";

const CACHE_TTL_MS = 30_000;
let cachedDb: unknown = null;
let cachedList: Bu[] | null = null;
let cachedAt = 0;
let generation = 0;

/** Invalidate after a BU write so the next read fetches the new list immediately. */
export function invalidateBusCache() {
  generation += 1;
  cachedDb = null;
  cachedList = null;
  cachedAt = 0;
}

function publish(list: Bu[]) {
  if (list.length) setBus(list);
}

export async function loadBus(): Promise<Bu[]> {
  const db = await getDb();
  const now = Date.now();
  if (cachedDb === db && cachedList !== null && now - cachedAt < CACHE_TTL_MS) {
    publish(cachedList);
    return cachedList;
  }

  const requestGeneration = generation;
  const rows = await db.select().from(schema.businessUnits).orderBy(asc(schema.businessUnits.createdAt), asc(schema.businessUnits.code));
  const list = rows.map((r) => ({ code: r.code, name: r.name, country: r.country, currency: r.currency, active: r.active }));
  // Do not let an older in-flight read overwrite a newer invalidation.
  if (requestGeneration === generation) {
    cachedDb = db;
    cachedList = list;
    cachedAt = Date.now();
    publish(list);
  }
  return list;
}

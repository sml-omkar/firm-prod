import path from "node:path";
import fs from "node:fs";
import * as schema from "./schema";
import type { PgDatabase } from "drizzle-orm/pg-core";

// One database handle for the whole server process.
// DATABASE_URL set  -> real PostgreSQL via node-postgres.
// DATABASE_URL empty -> embedded PostgreSQL (PGlite) in ./data/pgdata (no install needed).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DB = PgDatabase<any, typeof schema>;

const g = globalThis as unknown as { __firmDb?: DB; __firmDbReady?: Promise<DB> };

async function create(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    // AWS RDS and most managed PostgreSQL services require TLS. Set DATABASE_SSL_CA to the provider's CA bundle
    // (for RDS: https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem) to verify the server certificate.
    const caFile = process.env.DATABASE_SSL_CA;
    const ssl = caFile ? { ca: fs.readFileSync(caFile, "utf8"), rejectUnauthorized: true } : undefined;
    const pool = new Pool({ connectionString: url, max: 10, ssl });
    return drizzle(pool, { schema }) as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const dir = path.resolve(process.cwd(), "data", "pgdata");
  fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  return drizzle(client, { schema }) as unknown as DB;
}

export async function getDb(): Promise<DB> {
  if (g.__firmDb) return g.__firmDb;
  if (!g.__firmDbReady) g.__firmDbReady = create().then((d) => (g.__firmDb = d));
  return g.__firmDbReady;
}

/** Used by tests to inject an in-memory database. */
export function setDb(db: DB) {
  g.__firmDb = db;
  g.__firmDbReady = Promise.resolve(db);
}

export { schema };

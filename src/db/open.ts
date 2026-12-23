import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { keepParametersOutOfErrors } from "./errors";
import * as schema from "./schema";

keepParametersOutOfErrors();

export type Db = PgDatabase<PgQueryResultHKT, typeof schema, ExtractTablesWithRelations<typeof schema>>;

export interface Database {
  db: Db;
  close: () => Promise<void>;
}

/** ADR 5: `pglite:<folder>` or `pglite:memory` runs in-process; anything else is Postgres. */
export async function openDatabase(url: string): Promise<Database> {
  return url.startsWith("pglite:") ? openPglite(url.slice("pglite:".length)) : openPostgres(url);
}

async function openPglite(location: string): Promise<Database> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");

  if (location !== "memory") await mkdir(location, { recursive: true });
  const client = await PGlite.create(location === "memory" ? "memory://" : location);
  const db = drizzle({ client, schema });
  // Only one process can open the folder, so nothing else could migrate it while the app runs.
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { db, close: () => client.close() };
}

// ADR 6: node-postgres over TCP.
async function openPostgres(url: string): Promise<Database> {
  const { attachDatabasePool } = await import("@vercel/functions");
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");

  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5_000 });
  pool.on("error", (error) => {
    console.error("Idle database connection failed:", error.message);
  });
  attachDatabasePool(pool);
  return { db: drizzle({ client: pool, schema }), close: () => pool.end() };
}

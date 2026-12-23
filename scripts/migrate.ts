import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

/** Any fixed number, as long as nothing else in this database locks it. */
const migrationLock = 4_010_207;

/** Postgres quotes values in its messages, and connection failures name the host. The code says enough. */
function codeOf(error: unknown): string {
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  return typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : "unknown";
}

/**
 * Applies the committed migrations that this database does not have yet, all in one transaction, so a
 * failure leaves it as it was. A second run at the same time waits for the first, then finds nothing
 * to do. The lock belongs to the connection, so it needs a direct address, and a killed run frees it.
 */
export async function migrateDatabase(url: string, migrationsFolder = "drizzle"): Promise<void> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
  // Without a listener, a connection that drops ends the process with the driver's own message.
  client.on("error", () => undefined);
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Could not connect to the database to migrate it (${codeOf(error)}). Check DATABASE_URL_UNPOOLED, or DATABASE_URL if that is the only one set.`,
      { cause: error },
    );
  }
  try {
    // Also stops a migration from waiting forever for a table that the running app holds.
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock($1)", [migrationLock]);
    await migrate(drizzle({ client }), { migrationsFolder });
  } catch (error) {
    throw new Error(
      `A migration failed (Postgres error ${codeOf(error)}). The database is unchanged. Fix the newest file in drizzle/, or redeploy if another build held the lock (55P03).`,
      { cause: error },
    );
  } finally {
    await client.end();
  }
}

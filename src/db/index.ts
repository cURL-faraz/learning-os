import "server-only";
import { getEnv } from "@/env";
import { openDatabase, type Database, type Db } from "./open";

export { openDatabase, type Database, type Db };
export * from "./schema";

// Next loads this module more than once per process, and a PGlite folder allows one opener.
const shared = globalThis as typeof globalThis & { learningOsDatabase?: Promise<Database> };

/** The app's database, opened on first use. */
export async function getDb(): Promise<Db> {
  shared.learningOsDatabase ??= openDatabase(getEnv().DATABASE_URL);
  return (await shared.learningOsDatabase).db;
}

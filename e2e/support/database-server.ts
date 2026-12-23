// A throwaway in-memory Postgres that the app and the browser tests both connect to.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const db = await PGlite.create();
await migrate(drizzle(db), { migrationsFolder: "drizzle" });
await new PGLiteSocketServer({ db, port: Number(process.argv[2]), maxConnections: 20 }).start();

// A throwaway in-memory Postgres that the app and the browser tests both connect to.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const db = await PGlite.create();
await migrate(drizzle(db), { migrationsFolder: "drizzle" });

// The server passes on the messages of all its connections one by one, but PGlite has one session. A query with
// parameters is several messages, up to a Sync. Beside a transaction, another connection could get a turn in
// between, which Postgres itself never allows. So a query that is half sent holds the turn as a transaction does.
const [SYNC, QUERY] = ["S".charCodeAt(0), "Q".charCodeAt(0)];
/** Parse, Bind, Describe, Execute, Close and Flush. */
const parts = new Set(Array.from("PBDECH", (type) => type.charCodeAt(0)));
let isHalfSent = false;
const [passOn, isInTransaction, exec] = [db.execProtocolRawStream.bind(db), db.isInTransaction.bind(db), db.exec.bind(db)];
db.execProtocolRawStream = (message, options) => {
  const type = message[0] ?? 0;
  if (parts.has(type)) isHalfSent = true;
  else if (type === SYNC || type === QUERY) isHalfSent = false;
  return passOn(message, options);
};
db.isInTransaction = () => isHalfSent || isInTransaction();
// The server rolls back when the connection that has the turn is lost.
db.exec = (...given) => {
  isHalfSent = false;
  return exec(...given);
};

await new PGLiteSocketServer({ db, port: Number(process.argv[2]), maxConnections: 20 }).start();

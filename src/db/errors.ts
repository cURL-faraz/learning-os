import { DrizzleQueryError } from "drizzle-orm/errors";
import { PgPreparedQuery } from "drizzle-orm/pg-core";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** What may be known about a failure: Postgres quotes values in its message, detail and where. */
function describe(cause: unknown): Error {
  if (!isRecord(cause)) return new Error("Unknown database failure");
  const { code, severity, table, column, constraint } = cause;
  if (severity !== undefined) {
    const error = new Error(`Postgres error ${String(code)}`);
    return Object.assign(error, { code, table, column, constraint });
  }
  // A failed connection says only where it tried to go. A TypeError may quote a value.
  const message = cause instanceof Error && !(cause instanceof TypeError) ? cause.message : "Invalid parameter";
  return Object.assign(new Error(message), { code });
}

interface Runner {
  queryWithCache: (query: string, params: unknown[], run: () => Promise<unknown>) => Promise<unknown>;
}

/**
 * Drizzle puts every parameter in its error message, and errors end up in logs (Better Auth's and
 * Next's), so parameters such as emails and login tokens must go before the error leaves this module.
 * Drizzle has no setting for it: this wraps the one internal method all its Postgres queries run
 * through. The tests in db.test.ts fail if an upgrade moves it.
 */
export function keepParametersOutOfErrors(): void {
  const runner = PgPreparedQuery.prototype as unknown as Runner;
  const original = runner.queryWithCache;
  runner.queryWithCache = async function (this: Runner, ...args) {
    try {
      return await original.apply(this, args);
    } catch (error) {
      if (!(error instanceof DrizzleQueryError)) throw error;
      throw new Error(`Failed query: ${error.query}`, { cause: describe(error.cause) });
    }
  };
}

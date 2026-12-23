import { createHmac, randomUUID } from "node:crypto";
import { test as base, type BrowserContext } from "@playwright/test";
import { Client } from "pg";

export { expect } from "@playwright/test";

/** Runs one statement in the app's own database, and gives its rows. */
export async function databaseQuery(statement: string): Promise<unknown[]> {
  const client = new Client({ connectionString: process.env["E2E_DATABASE_URL"] });
  await client.connect();
  const { rows } = await client.query<Record<string, unknown>>(statement);
  await client.end();
  return rows;
}

/** Replaces the learner with a fresh one and creates their login session, straight in the database. */
async function logIn(context: BrowserContext, baseURL: string) {
  const client = new Client({ connectionString: process.env["E2E_DATABASE_URL"] });
  await client.connect();
  const [id, token] = [randomUUID(), randomUUID()];
  await client.query("delete from learner");
  await client.query("insert into learner (id, name, email) values ($1, 'Test Learner', 'learner@example.test')", [id]);
  await client.query(
    "insert into login_account (id, provider_id, account_id, learner_id) values ($1, 'github', '1001', $2)",
    [randomUUID(), id],
  );
  await client.query(
    "insert into login_session (id, token, learner_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')",
    [randomUUID(), token, id],
  );
  await client.end();

  const signature = createHmac("sha256", process.env["E2E_AUTH_SECRET"] ?? "").update(token).digest("base64");
  await context.addCookies([
    {
      name: "learning-os.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      url: baseURL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/** `test` starts anonymous. `learnerTest` starts logged in as a new learner with no progress. */
export const test = base;
export const learnerTest = base.extend<{ loggedIn: undefined }>({
  loggedIn: [
    async ({ context, baseURL }, use) => {
      await logIn(context, baseURL ?? "");
      await use(undefined);
    },
    { auto: true },
  ],
});

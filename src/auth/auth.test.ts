import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { LEARNER_GITHUB_ID, stubEnv } from "../../tests/support/env";
import { browserCookies, cookieHeader, cookieOptions } from "../../tests/support/next-headers";

vi.mock("next/headers", () => import("../../tests/support/next-headers"));

const home = "http://localhost:3000/";
const refused = "http://localhost:3000/login/refused";

// Loads Better Auth and migrates the database once, so the first test does not pay for it.
beforeAll(async () => {
  stubEnv();
  const { getLearner } = await import("./index");
  await getLearner();
});

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(async () => {
  browserCookies.clear();
  await restart({}, { emptyDatabase: true });
});

/** Loads the app afresh with a changed environment; the database stays unless emptied. */
async function restart(env: Record<string, string | undefined>, options = { emptyDatabase: false }) {
  vi.resetModules();
  stubEnv(env);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  if (options.emptyDatabase) {
    const { getDb, learner } = await import("@/db");
    const db = await getDb();
    await db.delete(learner);
  }
}

async function rows() {
  const { getDb, learner, loginAccount, loginSession } = await import("@/db");
  const db = await getDb();
  return {
    learners: await db.select().from(learner),
    accounts: await db.select().from(loginAccount),
    loginSessions: await db.select().from(loginSession),
  };
}

/** Every row in every table, known to the schema or not. */
async function countAllRows(): Promise<number> {
  const { getDb } = await import("@/db");
  const db = await getDb();
  const tables = await db.execute(
    sql`select table_name as name from information_schema.tables where table_schema = 'public'`,
  );
  let total = 0;
  for (const { name } of (tables as { rows: { name: string }[] }).rows) {
    total += await db.$count(sql.identifier(name));
  }
  return total;
}

/** Makes the database fail for real on one kind of write, until the returned function is called. */
async function breakDatabase(write: "insert" | "delete", table: string) {
  const { getDb } = await import("@/db");
  const db = await getDb();
  await db.execute(
    sql`create or replace function fail() returns trigger language plpgsql as $$ begin raise exception 'broken by the test'; end $$`,
  );
  await db.execute(
    sql`create trigger broken before ${sql.raw(write)} on ${sql.identifier(table)} for each row execute function fail()`,
  );
  const repair = () => db.execute(sql`drop trigger if exists broken on ${sql.identifier(table)}`);
  onTestFinished(async () => {
    await repair();
  });
  return repair;
}

const nothing = { learners: [], accounts: [], loginSessions: [] };

async function redirectOf(action: Promise<unknown>): Promise<string> {
  const error = await action.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
  if (!digest.startsWith("NEXT_REDIRECT;")) throw new Error("Expected a redirect", { cause: error });
  return digest.split(";").slice(2, -2).join(";");
}

const github = vi.fn<(url: string, body: string) => void>();

/** GitHub's three endpoints, faked at the network. */
function fakeGitHub({ id, email = "someone@example.test" }: { id: number; email?: string }) {
  github.mockClear();
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const replies: Record<string, unknown> = {
      "https://github.com/login/oauth/access_token": { access_token: "gh-token", token_type: "bearer" },
      "https://api.github.com/user": { id, login: "someone", name: "Someone", email },
      "https://api.github.com/user/emails": [{ email, primary: true, verified: true }],
    };
    if (!(url in replies)) throw new Error(`Unexpected request to ${url}`);
    github(url, init?.body instanceof URLSearchParams ? init.body.toString() : inspect(init?.body));
    return Promise.resolve(Response.json(replies[url]));
  });
}

/** Presses the login button; returns GitHub's page and the address GitHub will send the browser back to. */
async function startLogIn() {
  const { logIn } = await import("./index");
  const authorize = new URL(await redirectOf(logIn()));
  expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
  const callback = new URL(authorize.searchParams.get("redirect_uri") ?? "");
  callback.searchParams.set("code", "code");
  callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");
  return { authorize, callback };
}

/** Comes back from GitHub; returns where the browser lands. */
async function comeBack(callback: URL): Promise<URL> {
  const { finishLogIn } = await import("./index");
  const response = await finishLogIn(new Request(callback, { headers: { cookie: cookieHeader() } }));
  for (const cookie of response.headers.getSetCookie()) {
    const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
    if (value) browserCookies.set(name, decodeURIComponent(value));
    else browserCookies.delete(name);
  }
  return new URL(response.headers.get("location") ?? "", home);
}

async function logInAs(account: { id: number; email?: string }): Promise<URL> {
  fakeGitHub(account);
  return comeBack((await startLogIn()).callback);
}

const hasLoginCookie = () => [...browserCookies.keys()].some((name) => name.includes("session_token"));

test("the learner logs in and the guard lets them through", async () => {
  expect((await logInAs({ id: Number(LEARNER_GITHUB_ID) })).href).toBe(home);
  const { requireLearner } = await import("./index");
  expect(await requireLearner()).toMatchObject({ name: "Someone" });
});

test("GitHub tokens are not kept", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const { accounts } = await rows();
  expect(accounts).toHaveLength(1);
  expect(JSON.stringify(accounts)).not.toContain("gh-token");
});

test("a different account is sent to the refused page and leaves nothing behind", async () => {
  const landed = await logInAs({ id: 2002 });
  expect(landed.origin + landed.pathname).toBe(refused);
  expect(landed.searchParams.get("error")).toBe("not_the_learner");
  expect(await rows()).toEqual(nothing);
  expect(hasLoginCookie()).toBe(false);
});

test("a different account with the learner's email does not get in", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID), email: "learner@example.test" });
  const before = await rows();
  browserCookies.clear();
  const landed = await logInAs({ id: 2002, email: "learner@example.test" });
  expect(landed.pathname).toBe("/login/refused");
  expect(await rows()).toEqual(before);
  expect(hasLoginCookie()).toBe(false);
});

test.each([undefined, "", "octocat", " 1001"])(
  "with allowed ID %j nobody can log in",
  async (ALLOWED_GITHUB_ID) => {
    await restart({ ALLOWED_GITHUB_ID });
    expect((await logInAs({ id: Number(LEARNER_GITHUB_ID) })).pathname).toBe("/login/refused");
    expect(await rows()).toEqual(nothing);
  },
);

test("changing the allowed ID ends existing login sessions and blocks new ones", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const secret = process.env["BETTER_AUTH_SECRET"];
  await restart({ ALLOWED_GITHUB_ID: "3003", BETTER_AUTH_SECRET: secret });
  const { requireLearner } = await import("./index");
  expect(await redirectOf(requireLearner())).toBe("/login");

  const { loginSessions } = await rows();
  expect((await logInAs({ id: Number(LEARNER_GITHUB_ID) })).pathname).toBe("/login/refused");
  expect((await rows()).loginSessions).toEqual(loginSessions);
});

const stateCookie = "learning-os.oauth_state";
const TEN_MINUTES = 10 * 60;

test("starting a login writes nothing to the database", async () => {
  await startLogIn();
  await startLogIn();
  expect(await countAllRows()).toBe(0);
});

test("a started login lives in an encrypted, short-lived cookie that scripts cannot read", async () => {
  fakeGitHub({ id: Number(LEARNER_GITHUB_ID) });
  const { authorize, callback } = await startLogIn();
  const challenge = authorize.searchParams.get("code_challenge");
  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  expect(cookieOptions.get(stateCookie)).toMatchObject({ httpOnly: true, sameSite: "lax", maxAge: TEN_MINUTES });
  const cookie = browserCookies.get(stateCookie) ?? "";
  expect(cookie).toMatch(/^\S{100,}$/);
  expect(cookie).not.toContain(callback.searchParams.get("state"));
  expect(Buffer.from(cookie, "hex").toString("latin1")).not.toContain("codeVerifier");

  await comeBack(callback);
  const exchange = github.mock.calls.find(([url]) => url.endsWith("access_token"))?.[1] ?? "";
  const verifier = new URLSearchParams(exchange).get("code_verifier") ?? "";
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
});

test.each<[string, (callback: URL) => void]>([
  ["a forged state", (callback) => { callback.searchParams.set("state", "forged"); }],
  ["no state", (callback) => { callback.searchParams.delete("state"); }],
  ["a login started in another browser", () => { browserCookies.clear(); }],
  ["a forged cookie", () => { browserCookies.set(stateCookie, "ab".repeat(400)); }],
  ["an expired login", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + (TEN_MINUTES + 1) * 1000 });
  }],
])("the way back is refused with %s", async (_name, spoil) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fakeGitHub({ id: Number(LEARNER_GITHUB_ID) });
  const { callback } = await startLogIn();
  spoil(callback);
  const landed = await comeBack(callback);
  expect(landed.origin + landed.pathname).toBe(refused);
  expect(github).not.toHaveBeenCalled();
  expect(await rows()).toEqual(nothing);
  expect(hasLoginCookie()).toBe(false);
});

test("the way back works once", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fakeGitHub({ id: Number(LEARNER_GITHUB_ID) });
  const { callback } = await startLogIn();
  expect((await comeBack(callback)).href).toBe(home);
  github.mockClear();
  expect((await comeBack(callback)).pathname).toBe("/login/refused");
  expect(github).not.toHaveBeenCalled();
  expect((await rows()).loginSessions).toHaveLength(1);
});

test("a database failure during login is logged without personal details or tokens", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  await breakDatabase("insert", "learner");
  await logInAs({ id: Number(LEARNER_GITHUB_ID), email: "learner@example.test" });
  const logged = inspect(log.mock.calls, { depth: null });
  expect(logged).toContain('insert into "learner"');
  expect(logged).not.toContain("learner@example.test");
  expect(logged).not.toContain("gh-token");
});

test("logging out ends the login session", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const { hasJustLoggedOut, logOut, requireLearner } = await import("./index");
  expect(await hasJustLoggedOut()).toBe(false);
  expect(await redirectOf(logOut())).toBe("/login");
  // The login page then forgets what this browser kept, which it must not do when a login only ran out.
  expect(await hasJustLoggedOut()).toBe(true);
  expect((await rows()).loginSessions).toEqual([]);
  expect(await redirectOf(requireLearner())).toBe("/login");
});

test("when the login session cannot be deleted, logging out fails and can be tried again", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const { hasJustLoggedOut, logOut, requireLearner } = await import("./index");
  const repair = await breakDatabase("delete", "login_session");
  await expect(logOut()).rejects.toThrow("Failed query");
  expect(await hasJustLoggedOut()).toBe(false);
  expect(hasLoginCookie()).toBe(true);
  await repair();
  expect(await redirectOf(logOut())).toBe("/login");
  expect(await redirectOf(requireLearner())).toBe("/login");
});

test("a new secret ends every login session", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  await restart({});
  const { requireLearner } = await import("./index");
  expect(await redirectOf(requireLearner())).toBe("/login");
});

test("the learner can move to another GitHub account, as the README describes", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const before = (await rows()).learners.map(({ id }) => id);
  const { getDb, loginAccount } = await import("@/db");
  const db = await getDb();
  await db.update(loginAccount).set({ accountId: "3003" }).where(eq(loginAccount.providerId, "github"));
  await restart({ ALLOWED_GITHUB_ID: "3003" });
  browserCookies.clear();
  expect((await logInAs({ id: 3003, email: "new@example.test" })).href).toBe(home);
  expect((await rows()).learners.map(({ id }) => id)).toEqual(before);
});

test("an API route behind the guard: 401 for a stranger, the learner is handed over otherwise", async () => {
  const { withLearner } = await import("./index");
  const handler = vi.fn((_request: Request, { learner }: { learner: { name: string } }) =>
    Promise.resolve(Response.json(learner.name)),
  );
  const route = withLearner(handler);
  const call = () => route(new Request(`${home}api/x`), { params: Promise.resolve({}) });

  expect((await call()).status).toBe(401);
  expect(handler).not.toHaveBeenCalled();
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  expect(await (await call()).json()).toBe("Someone");
});

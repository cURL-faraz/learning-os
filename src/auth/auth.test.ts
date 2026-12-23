import { beforeEach, expect, test, vi } from "vitest";
import { LEARNER_GITHUB_ID, stubEnv } from "../../tests/support/env";
import { browserCookies, cookieHeader } from "../../tests/support/next-headers";

vi.mock("next/headers", () => import("../../tests/support/next-headers"));

const home = "http://localhost:3000/";
const refused = "http://localhost:3000/login/refused";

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
    const { getDb, learner, loginVerification } = await import("@/db");
    const db = await getDb();
    await db.delete(learner);
    await db.delete(loginVerification);
  }
}

async function rows() {
  const { getDb, learner, loginAccount, loginSession } = await import("@/db");
  const db = await getDb();
  return {
    learners: await db.select().from(learner),
    accounts: await db.select().from(loginAccount),
    sessions: await db.select().from(loginSession),
  };
}
const nothing = { learners: [], accounts: [], sessions: [] };

async function redirectOf(action: Promise<unknown>): Promise<string> {
  const error = await action.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
  if (!digest.startsWith("NEXT_REDIRECT;")) throw new Error("Expected a redirect", { cause: error });
  return digest.split(";").slice(2, -2).join(";");
}

/** The whole login, with GitHub's three endpoints faked at the network. */
async function logInAs(github: { id: number; email?: string }) {
  const email = github.email ?? "someone@example.test";
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    const replies: Record<string, unknown> = {
      "https://github.com/login/oauth/access_token": { access_token: "gh-token", token_type: "bearer" },
      "https://api.github.com/user": { id: github.id, login: "someone", name: "Someone", email },
      "https://api.github.com/user/emails": [{ email, primary: true, verified: true }],
    };
    if (!(url in replies)) throw new Error(`Unexpected request to ${url}`);
    return Promise.resolve(Response.json(replies[url]));
  });

  const { finishLogIn, logIn } = await import("./index");
  const authorize = new URL(await redirectOf(logIn()));
  expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
  const callback = new URL(authorize.searchParams.get("redirect_uri") ?? "");
  callback.searchParams.set("code", "code");
  callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");

  const response = await finishLogIn(new Request(callback, { headers: { cookie: cookieHeader() } }));
  for (const cookie of response.headers.getSetCookie()) {
    const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
    if (value) browserCookies.set(name, decodeURIComponent(value));
    else browserCookies.delete(name);
  }
  return new URL(response.headers.get("location") ?? "", home);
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

  const { sessions } = await rows();
  expect((await logInAs({ id: Number(LEARNER_GITHUB_ID) })).pathname).toBe("/login/refused");
  expect((await rows()).sessions).toEqual(sessions);
});

test("a forged callback is refused", async () => {
  const { finishLogIn } = await import("./index");
  const response = await finishLogIn(
    new Request("http://localhost:3000/api/auth/callback/github?code=x&state=forged"),
  );
  expect(response.headers.get("location")).toContain("/login/refused?error=");
  expect(await rows()).toEqual(nothing);
});

test("logging out ends the login session", async () => {
  await logInAs({ id: Number(LEARNER_GITHUB_ID) });
  const { logOut, requireLearner } = await import("./index");
  expect(await redirectOf(logOut())).toBe("/login");
  expect((await rows()).sessions).toEqual([]);
  expect(await redirectOf(requireLearner())).toBe("/login");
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

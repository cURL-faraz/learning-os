import { Client } from "pg";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { stubEnv } from "../../tests/support/env";

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

async function load(overrides: Record<string, string | undefined> = {}) {
  stubEnv(overrides);
  const { getEnv } = await import("./index");
  return getEnv();
}

test("a complete environment is parsed", async () => {
  expect(await load()).toMatchObject({
    DATABASE_URL: "pglite:memory",
    ALLOWED_GITHUB_ID: "1001",
  });
});

test.each([undefined, "", " ", "0", "-5", "1.5", "0x10", " 1001", "1001 ", "1001,1002", "octocat", "1e3"])(
  "allowed GitHub ID %j means nobody",
  async (value) => {
    expect((await load({ ALLOWED_GITHUB_ID: value })).ALLOWED_GITHUB_ID).toBeNull();
  },
);

test.each([
  ["DATABASE_URL", undefined],
  ["DATABASE_URL", "mysql://localhost/x"],
  ["BETTER_AUTH_SECRET", "short-secret"],
  ["BETTER_AUTH_URL", "not a url"],
  ["GITHUB_CLIENT_ID", ""],
  ["GITHUB_CLIENT_SECRET", undefined],
])("a bad %s is named in the error, without its value", async (name, value) => {
  const error = await load({ [name]: value }).catch((caught: unknown) => caught);
  expect(String(error)).toContain(name);
  if (value) expect(String(error)).not.toContain(value);
});

const remote = "postgres://someone:hidden-word@db.example.test/app";
const verified = `${remote}?sslmode=verify-full`;

test.each([
  ["BETTER_AUTH_URL", "http://app.example.test", "https://"],
  ["BETTER_AUTH_URL", "http://localhost.example.test", "https://"],
  ["BETTER_AUTH_URL", "https://app.example.test/login", "path"],
  ["DATABASE_URL", `${remote}?sslmode=disable`, "sslmode=verify-full"],
  ["DATABASE_URL", `${remote}?sslmode=no-verify`, "sslmode=verify-full"],
  ["DATABASE_URL", `${remote}?sslmode=anything`, "sslmode=verify-full"],
  ["DATABASE_URL", `${remote}?sslmode=verify-full&sslmode=disable`, "sslmode=verify-full"],
  ["DATABASE_URL", "postgres://localhost/app?host=db.example.test&sslmode=disable", "sslmode=verify-full"],
  ["DATABASE_URL", "postgres://user:hidden-word@[broken/app", "postgres://"],
  ["DATABASE_URL", "postgres://user:hidden-word%zz@db.example.test/app", "percent-encoded"],
])("an unprotected %s is refused with the fix, without its value: %s", async (name, value, fix) => {
  const error = String(await load({ [name]: value }).catch((caught: unknown) => caught));
  expect(error).toContain(name);
  expect(error).toContain(fix);
  expect(error).not.toContain("example.test");
  expect(error).not.toContain("hidden-word");
});

test.each([
  ["BETTER_AUTH_URL", "https://app.example.test"],
  ["BETTER_AUTH_URL", "http://127.0.0.1:3000"],
  ["BETTER_AUTH_URL", "http://[::1]:3000"],
  ["DATABASE_URL", `${verified}&channel_binding=require`],
  ["DATABASE_URL", "postgres://postgres@127.0.0.1:5432/postgres"],
  ["DATABASE_URL", "postgresql://postgres@localhost/postgres"],
  ["DATABASE_URL", "postgres://postgres@[::1]/postgres"],
  ["DATABASE_URL", "postgres://postgres@localhost/postgres?sslmode=disable"],
])("a protected or local %s is accepted as it is: %s", async (name, value) => {
  expect(await load({ [name]: value })).toHaveProperty(name, value);
});

test.each([
  [remote, verified],
  [`${remote}?sslmode=prefer`, verified],
  [`${remote}?sslmode=require`, verified],
  [`${remote}?sslmode=verify-ca`, verified],
  [`${remote}?sslmode=require&channel_binding=require`, `${verified}&channel_binding=require`],
  [`${remote}?uselibpqcompat=true&sslmode=require`, verified],
  [`${remote}?sslmode=disable&sslmode=require`, verified],
  ["postgres://a:p%40ss%2Fw%25rd@db.example.test/app", "postgres://a:p%40ss%2Fw%25rd@db.example.test/app?sslmode=verify-full"],
  [
    "postgres://localhost/app?host=127.0.0.1&host=db.example.test",
    "postgres://localhost/app?host=db.example.test&sslmode=verify-full",
  ],
])("a remote database is always verified: %s", async (given, expected) => {
  expect((await load({ DATABASE_URL: given })).DATABASE_URL).toBe(expected);
});

test("the driver reads the rewritten address as meant: the right host, password and full verification", async () => {
  const given = "postgres://a:p%40ss%2Fw%25rd@db.example.test/app?sslmode=require&uselibpqcompat=true&channel_binding=require";
  const { DATABASE_URL } = await load({ DATABASE_URL: given });
  const { host, password, ssl } = new Client({ connectionString: DATABASE_URL });
  expect({ host, password, ssl }).toEqual({ host: "db.example.test", password: "p@ss/w%rd", ssl: {} });
});

describe("a production deployment", () => {
  const direct = "postgres://someone:hidden-word@ep-quiet-1.example.test/app?sslmode=require";
  const production = {
    DATABASE_URL: "postgres://someone:hidden-word@ep-quiet-1-pooler.example.test/app?sslmode=require",
    DATABASE_URL_UNPOOLED: direct,
    BETTER_AUTH_URL: "https://app.example.test",
  };
  async function check(overrides: Record<string, string | undefined> = {}) {
    stubEnv({ ...production, ...overrides });
    const { checkProductionEnv } = await import("./index");
    return checkProductionEnv();
  }

  test("migrates through the direct address", async () => {
    expect(await check()).toEqual({ migrationUrl: direct.replace("require", "verify-full") });
  });

  test("needs only DATABASE_URL when that address is direct", async () => {
    expect(await check({ DATABASE_URL: direct, DATABASE_URL_UNPOOLED: undefined })).toEqual({
      migrationUrl: direct.replace("require", "verify-full"),
    });
  });

  test.each([
    ["DATABASE_URL", undefined, "is missing"],
    ["DATABASE_URL", "postgres://user:hidden-word@[broken/app", "percent-encoded"],
    ["DATABASE_URL", "postgres://hidden-word@db.example.test/app?sslmode=disable", "sslmode=verify-full"],
    ["DATABASE_URL", "pglite:.data/db", "production database"],
    ["DATABASE_URL", "postgres://hidden-word@localhost/app", "production database"],
    ["DATABASE_URL_UNPOOLED", undefined, "-pooler"],
    ["DATABASE_URL_UNPOOLED", production.DATABASE_URL, "-pooler"],
    ["BETTER_AUTH_SECRET", undefined, "openssl rand -base64 32"],
    ["BETTER_AUTH_URL", undefined, "https://"],
    ["BETTER_AUTH_URL", "http://localhost:3000", "public address"],
    ["GITHUB_CLIENT_ID", undefined, "is missing"],
    ["GITHUB_CLIENT_SECRET", "", "is empty"],
    ["ALLOWED_GITHUB_ID", undefined, "numeric id"],
    ["ALLOWED_GITHUB_ID", "octocat", "numeric id"],
  ])("is stopped by a bad %s (%s), with the fix and without values", async (name, value, fix) => {
    const error = String(await check({ [name]: value }).catch((caught: unknown) => caught));
    expect(error).toMatch(new RegExp(`${name}: .*${fix}`));
    expect(error).not.toMatch(/hidden-word|example\.test|octocat/);
  });

  test("hears about every bad variable at once", async () => {
    const error = String(
      await check({ BETTER_AUTH_SECRET: undefined, ALLOWED_GITHUB_ID: undefined }).catch((caught: unknown) => caught),
    );
    expect(error).toContain("BETTER_AUTH_SECRET");
    expect(error).toContain("ALLOWED_GITHUB_ID");
  });
});

test("importing the module needs no environment, so a build needs no secrets", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  await expect(import("./index")).resolves.toBeDefined();
});

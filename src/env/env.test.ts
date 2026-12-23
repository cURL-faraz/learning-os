import { beforeEach, expect, test, vi } from "vitest";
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

test.each([
  ["BETTER_AUTH_URL", "http://app.example.test", "https://"],
  ["BETTER_AUTH_URL", "http://localhost.example.test", "https://"],
  ["DATABASE_URL", remote, "sslmode=verify-full"],
  ["DATABASE_URL", `${remote}?sslmode=require`, "sslmode=verify-full"],
  ["DATABASE_URL", `${remote}?sslmode=verify-full&sslmode=disable`, "sslmode=verify-full"],
  ["DATABASE_URL", "postgres://localhost/app?host=db.example.test", "sslmode=verify-full"],
  ["DATABASE_URL", "postgres://user:hidden-word@[broken/app", "postgres://"],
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
  ["DATABASE_URL", `${remote}?sslmode=verify-full&channel_binding=require`],
  ["DATABASE_URL", "postgres://postgres@127.0.0.1:5432/postgres"],
  ["DATABASE_URL", "postgresql://postgres@localhost/postgres"],
  ["DATABASE_URL", "postgres://postgres@[::1]/postgres"],
])("a protected or local %s is accepted: %s", async (name, value) => {
  expect(await load({ [name]: value })).toHaveProperty(name, value);
});

test("importing the module needs no environment, so a build needs no secrets", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  await expect(import("./index")).resolves.toBeDefined();
});

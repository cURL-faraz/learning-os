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

test("importing the module needs no environment, so a build needs no secrets", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  await expect(import("./index")).resolves.toBeDefined();
});

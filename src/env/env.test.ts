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
    vault: { kind: "folder", folder: "fixtures/vault" },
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
  ["VAULT_FOLDER", undefined],
  ["VAULT_REPOSITORY", "https://github.com/someone/vault"],
  ["VAULT_READ_TOKEN", "two\nlines"],
  ["VAULT_WEBHOOK_SECRET", "short"],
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

const github = {
  VAULT_FOLDER: "",
  VAULT_REPOSITORY: "someone/vault",
  VAULT_READ_TOKEN: "token_1",
  VAULT_WEBHOOK_SECRET: "s".repeat(32),
};

test("the vault can be a GitHub repository, on main unless told otherwise", async () => {
  expect((await load(github)).vault).toEqual({
    kind: "github",
    repository: "someone/vault",
    branch: "main",
    token: "token_1",
    webhookSecret: "s".repeat(32),
  });
});

test.each([
  ["VAULT_FOLDER", "fixtures/vault"],
  ["VAULT_READ_TOKEN", ""],
  ["VAULT_WEBHOOK_SECRET", ""],
])("a GitHub vault with %s=%j is refused by name", async (name, value) => {
  await expect(load({ ...github, [name]: value })).rejects.toThrow(name);
});

test("importing the module needs no environment, so a build needs no secrets", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  await expect(import("./index")).resolves.toBeDefined();
});

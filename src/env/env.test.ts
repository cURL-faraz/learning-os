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
  ["VAULT_REPOSITORY", "https://github.com/someone/vault"],
  ["VAULT_READ_TOKEN", "two\nlines"],
  ["VAULT_WEBHOOK_SECRET", "short"],
  ["SHOW_EXAMPLES", "perhaps"],
  ["QUIZ_TIME_ZONE", "Nowhere/Special"],
  ["ASK_TELEGRAM_CHAT", "@sample_answers"],
  ["ASK_TELEGRAM_CHAT", "https://t.me/sample_answers"],
  ["ASK_TELEGRAM_CHAT", "sample_answers?text=x"],
])("a bad %s is named in the error, without its value", async (name, value) => {
  const error = await load({ [name]: value }).catch((caught: unknown) => caught);
  expect(String(error)).toContain(name);
  if (value) expect(String(error)).not.toContain(value);
});

test.each([
  [undefined, false],
  ["", false],
  ["no", false],
  ["yes", true],
])("SHOW_EXAMPLES %j gives %j", async (value, expected) => {
  expect((await load({ SHOW_EXAMPLES: value })).SHOW_EXAMPLES).toBe(expected);
});

test.each([
  [undefined, undefined],
  ["", undefined],
  ["sample_answers_bot", "sample_answers_bot"],
])("ASK_TELEGRAM_CHAT %j gives %j", async (value, expected) => {
  expect((await load({ ASK_TELEGRAM_CHAT: value })).ASK_TELEGRAM_CHAT).toBe(expected);
});

test("the quizzes' time zone is UTC when none is set", async () => {
  expect((await load()).QUIZ_TIME_ZONE).toBe("UTC");
  vi.resetModules();
  expect((await load({ QUIZ_TIME_ZONE: "Europe/Paris" })).QUIZ_TIME_ZONE).toBe("Europe/Paris");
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
  [{}, null],
  [{ NOTES_WRITE_TOKEN: "token_2" }, { token: "token_2", exchange: null }],
  [{ NOTES_WRITE_TOKEN: "token_2", EXCHANGE_REPOSITORY: "someone/exchange" }, { token: "token_2", exchange: "someone/exchange" }],
])("writing notes and the exchange are optional: %j", async (values, sync) => {
  expect((await load({ ...github, ...values })).sync).toEqual(sync);
});

test.each([
  [{ EXCHANGE_REPOSITORY: "someone/exchange" }, "NOTES_WRITE_TOKEN: is missing"],
  [{ NOTES_WRITE_TOKEN: "to ken" }, "NOTES_WRITE_TOKEN: must be one GitHub token"],
  [{ NOTES_WRITE_TOKEN: "token_2", EXCHANGE_REPOSITORY: "exchange" }, "EXCHANGE_REPOSITORY: must look like owner/name"],
  [{ NOTES_WRITE_TOKEN: "token_2", EXCHANGE_REPOSITORY: "Someone/Vault" }, "EXCHANGE_REPOSITORY: must be another repository"],
  [{ NOTES_WRITE_TOKEN: "token_2", EXCHANGE_REPOSITORY: "someone/exchange", VAULT_FOLDER: "fixtures/vault", VAULT_REPOSITORY: "", VAULT_READ_TOKEN: "", VAULT_WEBHOOK_SECRET: "" }, "NOTES_WRITE_TOKEN: needs a vault on GitHub"],
  [{ NOTES_WRITE_TOKEN: "token_2", VAULT_REPOSITORY: "", VAULT_READ_TOKEN: "", VAULT_WEBHOOK_SECRET: "" }, "NOTES_WRITE_TOKEN: needs a vault on GitHub"],
])("%j is refused with the fix, and without the token", async (values, fix) => {
  const error = await load({ ...github, ...values }).catch((caught: unknown) => String(caught));
  expect(error).toContain(fix);
  expect(error).not.toMatch(/token_2|to ken/);
});

test("the vault is optional", async () => {
  expect((await load({ VAULT_FOLDER: undefined })).vault).toBeNull();
  expect((await load({ VAULT_FOLDER: "", VAULT_REPOSITORY: "", VAULT_READ_TOKEN: "" })).vault).toBeNull();
});

const badVaults: [name: string, value: string, fix: string][] = [
  ["VAULT_FOLDER", "fixtures/vault", "VAULT_FOLDER: is set together with VAULT_REPOSITORY. Remove one of the two"],
  ["VAULT_READ_TOKEN", "", "VAULT_READ_TOKEN: is missing"],
  ["VAULT_WEBHOOK_SECRET", "", "VAULT_WEBHOOK_SECRET: is missing"],
  ["VAULT_REPOSITORY", "", "VAULT_REPOSITORY: is missing"],
];
test.each(badVaults)("a GitHub vault with %s=%j is refused with the fix", async (name, value, fix) => {
  await expect(load({ ...github, [name]: value })).rejects.toThrow(fix);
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
    VAULT_FOLDER: "",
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

  test("needs no vault, and accepts a complete one", async () => {
    await expect(check()).resolves.toBeDefined();
    await expect(check(github)).resolves.toBeDefined();
  });

  test.each(badVaults)("is stopped by a GitHub vault with %s=%j", async (name, value, fix) => {
    await expect(check({ ...github, [name]: value })).rejects.toThrow(fix);
  });

  test("hears about every bad variable at once", async () => {
    const error = String(
      await check({ ...github, BETTER_AUTH_SECRET: undefined, ALLOWED_GITHUB_ID: undefined, VAULT_READ_TOKEN: "" }).catch((caught: unknown) => caught),
    );
    expect(error).toContain("BETTER_AUTH_SECRET");
    expect(error).toContain("ALLOWED_GITHUB_ID");
    expect(error).toContain("VAULT_READ_TOKEN");
  });
});

test("importing the module needs no environment, so a build needs no secrets", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  await expect(import("./index")).resolves.toBeDefined();
});

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import { migrateDatabase } from "../scripts/migrate";

interface VercelConfig {
  buildCommand: string;
  git: { deploymentEnabled: Record<string, boolean> };
}
const config = JSON.parse(await readFile("vercel.json", "utf8")) as VercelConfig;

test.each([
  ["main", true],
  ["build/first-lesson", false],
  ["ticket/2-deploy-ready", false],
  ["dependabot/npm_and_yarn/next-17", false],
  ["feature", false],
])("Vercel deploys a push to %s: %s", (branch, deployed) => {
  // As Vercel documents it: minimatch patterns, any matching `true` wins, and no match deploys.
  const rules = Object.entries(config.git.deploymentEnabled).filter(([pattern]) => path.matchesGlob(branch, pattern));
  expect(rules.length === 0 || rules.some(([, enabled]) => enabled)).toBe(deployed);
});

describe("the step before a build on Vercel", () => {
  /** Runs what vercel.json runs, up to the build itself, with only the given environment. */
  async function prepare(env: Record<string, string>): Promise<{ code: number; output: string }> {
    const [step = ""] = config.buildCommand.split(" && ");
    const [command = "", ...args] = step.split(" ");
    return new Promise((resolve) => {
      const options = { env: { PATH: process.env["PATH"], NODE_ENV: "production", ...env } as NodeJS.ProcessEnv };
      const child = execFile(command, args, options, (_error, stdout, stderr) => {
        resolve({ code: child.exitCode ?? -1, output: stdout + stderr });
      });
    });
  }

  const production = {
    VERCEL_ENV: "production",
    // .invalid never resolves, so reaching the database is visible as a failure to connect.
    DATABASE_URL: "postgres://someone:hidden-word@ep-1-pooler.example.invalid/app?sslmode=require",
    DATABASE_URL_UNPOOLED: "postgres://someone:hidden-word@ep-1.example.invalid/app?sslmode=require",
    BETTER_AUTH_SECRET: "hidden-word".repeat(4),
    BETTER_AUTH_URL: "https://app.example.test",
    GITHUB_CLIENT_ID: "hidden-word",
    GITHUB_CLIENT_SECRET: "hidden-word",
    ALLOWED_GITHUB_ID: "1001",
  };

  test("a production build stops on a bad variable and names it, without values", async () => {
    const { code, output } = await prepare({ ...production, ALLOWED_GITHUB_ID: "octocat", BETTER_AUTH_URL: "" });
    expect(code).toBe(1);
    expect(output).toContain("ALLOWED_GITHUB_ID");
    expect(output).toContain("BETTER_AUTH_URL");
    expect(output).not.toMatch(/hidden-word|octocat|example\.(invalid|test)/);
  });

  test("a production build with a good environment goes on to the database, and stops if it cannot", async () => {
    const { code, output } = await prepare(production);
    expect(code).toBe(1);
    expect(output).toContain("Could not connect to the database");
    expect(output).not.toMatch(/hidden-word|example\.invalid/);
  });

  test("a preview build touches no database, even if it is given one", async () => {
    const { code, output } = await prepare({ ...production, VERCEL_ENV: "preview" });
    expect(code).toBe(0);
    expect(output).toContain("no database is touched");
  });

  test("a build that cannot tell where it is going stops", async () => {
    const { code, output } = await prepare({});
    expect(code).toBe(1);
    expect(output).toContain("System Environment Variables");
  });
});

describe("migrating over the network", () => {
  let server: PGlite;
  let socket: PGLiteSocketServer;
  let url: string;

  beforeEach(async () => {
    server = await PGlite.create();
    socket = new PGLiteSocketServer({ db: server, port: 0, maxConnections: 5 });
    await socket.start();
    url = `postgres://postgres@${socket.getServerConn()}/postgres`;
  });
  afterEach(async () => {
    await socket.stop();
    await server.close();
  });

  const tables = async () =>
    (await server.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public'")).rows.map(
      ({ name }) => name,
    );

  test("creates the tables once; running it again changes nothing", async () => {
    await migrateDatabase(url);
    const first = await server.query("select * from drizzle.__drizzle_migrations");
    expect(await tables()).toContain("learner");
    await migrateDatabase(url);
    expect((await server.query("select * from drizzle.__drizzle_migrations")).rows).toEqual(first.rows);
  });

  /** A folder of migrations, each with the moment it was made. */
  async function migrations(...made: { tag: string; when: number; sql: string }[]): Promise<string> {
    const folder = await mkdtemp(path.join(tmpdir(), "learning-os-"));
    onTestFinished(() => rm(folder, { recursive: true }));
    await mkdir(path.join(folder, "meta"));
    const entries = made.map(({ tag, when }, idx) => ({ idx, version: "7", when, tag, breakpoints: true }));
    await writeFile(path.join(folder, "meta/_journal.json"), JSON.stringify({ version: "7", dialect: "postgresql", entries }));
    for (const { tag, sql } of made) await writeFile(path.join(folder, `${tag}.sql`), sql);
    return folder;
  }
  const good = { tag: "0000_good", when: 2, sql: "create table good (id int);" };

  test("a failing migration undoes everything before it and says which error, without values", async () => {
    const folder = await migrations(good, { tag: "0001_bad", when: 3, sql: "select 'hidden-word'::int;" });
    const error = await migrateDatabase(url, folder).catch((caught: unknown) => caught);
    expect(String(error)).toContain("22P02");
    expect(String(error)).not.toContain("hidden-word");
    expect(await tables()).toEqual([]);
  });

  test("a migration that was skipped, because a later one ran first, is named", async () => {
    await migrateDatabase(url, await migrations(good));
    const folder = await migrations(good, { tag: "0001_late", when: 1, sql: "create table late (id int);" });
    await expect(migrateDatabase(url, folder)).rejects.toThrow(/0001_late.*not applied/);
    expect(await tables()).toEqual(["good"]);
  });
});

test("each migration is newer than the one before; the migrator silently skips any other", async () => {
  const journal = JSON.parse(await readFile("drizzle/meta/_journal.json", "utf8")) as { entries: { when: number }[] };
  const times = journal.entries.map(({ when }) => when);
  expect(times.length).toBeGreaterThan(1);
  expect(times).toEqual([...new Set(times)].sort((a, b) => a - b));
});

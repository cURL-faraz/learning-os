import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, expect, test, vi } from "vitest";
import { stubEnv } from "./support/env";
import { browserCookies } from "./support/next-headers";
import { discoverEntries, publicFiles, type Entry } from "./support/routes";

vi.mock("next/headers", () => import("./support/next-headers"));

beforeEach(() => {
  browserCookies.clear();
  stubEnv();
});

type Exported = Record<string, unknown>;
const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

async function goesToLogin(call: () => unknown): Promise<boolean> {
  try {
    await call();
    return false;
  } catch (error) {
    const digest = error instanceof Error && "digest" in error ? String(error.digest) : "";
    return /^NEXT_REDIRECT;\w+;\/login;/.test(digest);
  }
}

async function isRefused(call: () => unknown): Promise<boolean> {
  try {
    const response = await call();
    return response instanceof Response && response.status === 401;
  } catch {
    return false;
  }
}

/** Calls everything in the file as an anonymous visitor; returns what let them in. */
async function leaks({ file, kind }: Entry): Promise<string[]> {
  const exported = (await import(pathToFileURL(path.resolve(file)).href)) as Exported;
  const names = {
    screen: ["default", ...("generateMetadata" in exported ? ["generateMetadata"] : [])],
    api: methods.filter((method) => method in exported),
    actions: Object.keys(exported),
  }[kind];

  const found: string[] = [];
  for (const name of names) {
    const target = exported[name];
    const props = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
    const call = (...args: unknown[]): unknown =>
      typeof target === "function" ? Reflect.apply(target, undefined, args) : undefined;
    const safe =
      kind === "api"
        ? await isRefused(() => call(new Request("http://localhost:3000/", { method: name }), props))
        : await goesToLogin(() => call(props));
    if (!safe) found.push(`${file} ${name}`);
  }
  return found;
}

const entries = discoverEntries("src");

test.each(entries.filter(({ file }) => !publicFiles.includes(file)))(
  "$file refuses an anonymous visitor",
  async (entry) => {
    expect(await leaks(entry)).toEqual([]);
  },
);

test("the public list has no leftovers", () => {
  const files = entries.map(({ file }) => file);
  expect(files).toEqual(expect.arrayContaining(publicFiles));
});

test("the check itself catches every kind of forgotten guard", async () => {
  const root = "tests/fixtures/leaky-app";
  const found = (await Promise.all(discoverEntries(root).map(leaks))).flat();
  expect(found.map((leak) => leak.slice(root.length + 1)).sort()).toEqual([
    "(group)/titled/[id]/page.tsx generateMetadata",
    "actions.ts open",
    "api/half/route.ts POST",
    "api/open/route.ts GET",
    "client/page.tsx default",
    "open/layout.tsx default",
    "open/page.tsx default",
  ]);
});

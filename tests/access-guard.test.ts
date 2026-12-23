import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { stubEnv } from "./support/env";
import { browserCookies } from "./support/next-headers";
import { discoverEntries, publicExports, uncheckedFolders, type Entry } from "./support/routes";

vi.mock("next/headers", () => import("./support/next-headers"));
// Only Next's own compiler can run this one.
vi.mock("next/font/local", () => ({ default: () => ({ variable: "" }) }));

// Loads Better Auth and migrates the database once, so no single test pays for it.
beforeAll(async () => {
  stubEnv();
  const { getLearner } = await import("@/auth");
  await getLearner();
});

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

const load = async (file: string) => (await import(pathToFileURL(path.resolve(file)).href)) as Exported;

/** Calls everything in the file that is not public, as an anonymous visitor; returns what let them in. */
async function leaks({ file, kind }: Entry, isPublic = publicExports): Promise<string[]> {
  const exported = await load(file);
  // Next calls generateMetadata, generateViewport and the like on each request.
  // generateStaticParams runs during the build and sees no visitor.
  const generators = Object.keys(exported).filter(
    (name) => name.startsWith("generate") && name !== "generateStaticParams",
  );
  const names = {
    screen: ["default", ...generators],
    api: methods.filter((method) => method in exported),
    actions: Object.keys(exported),
  }[kind].filter((name) => !isPublic[file]?.includes(name));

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

test.each(entries)("$file refuses an anonymous visitor, except where public", async (entry) => {
  expect(await leaks(entry)).toEqual([]);
});

test("the public list has no leftovers", async () => {
  const files = entries.map(({ file }) => file);
  for (const [file, names] of Object.entries(publicExports)) {
    expect(files).toContain(file);
    expect(Object.keys(await load(file))).toEqual(expect.arrayContaining(names));
  }
});

test("making one export public leaves the rest of its file checked", async () => {
  const file = "tests/fixtures/leaky-app/actions.ts";
  const entry: Entry = { file, kind: "actions", url: "/" };
  expect(await leaks(entry, { [file]: ["safe"] })).toEqual([`${file} open`]);
  expect(await leaks(entry, { [file]: ["open"] })).toEqual([]);
});

test("Next serves no folder that the check does not read", () => {
  expect(uncheckedFolders(".")).toEqual([]);
});

test.each(["app", "pages", "src/pages"])("a %s folder is reported", async (folder) => {
  const root = await mkdtemp(path.join(tmpdir(), "learning-os-"));
  await mkdir(path.join(root, folder), { recursive: true });
  expect(uncheckedFolders(root)).toEqual([folder]);
  await rm(root, { recursive: true });
});

test("the check itself catches every kind of forgotten guard", async () => {
  const root = "tests/fixtures/leaky-app";
  const found = (await Promise.all(discoverEntries(root).map((entry) => leaks(entry)))).flat();
  expect(found.map((leak) => leak.slice(root.length + 1)).sort()).toEqual([
    "(group)/titled/[id]/page.tsx generateMetadata",
    "(group)/titled/[id]/page.tsx generateViewport",
    ".well-known/open/route.ts GET",
    "actions.ts open",
    "api/half/route.ts POST",
    "api/open/route.ts GET",
    "api/tsx/route.tsx GET",
    "client/page.tsx default",
    "global-not-found.tsx default",
    "open/forbidden.tsx default",
    "open/layout.tsx default",
    "open/loading.tsx default",
    "open/not-found.tsx default",
    "open/page.tsx default",
    "open/unauthorized.tsx default",
  ]);
});

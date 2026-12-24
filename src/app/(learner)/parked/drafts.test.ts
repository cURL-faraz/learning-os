import { beforeEach, expect, test, vi } from "vitest";

let items: Map<string, string>;
let listeners: Map<string, (event: unknown) => void>;

function stubBrowser({ isFull = false } = {}) {
  const storage = new Proxy({}, {
    ownKeys: () => [...items.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    get: (_, name) =>
      ({
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (isFull) throw new Error("QuotaExceededError");
          items.set(key, value);
        },
        removeItem: (key: string) => items.delete(key),
      })[String(name)],
  });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", {
    addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
  });
}
/** A page of its own, with the same storage. */
async function openPage() {
  vi.resetModules();
  return import("./drafts");
}
beforeEach(() => {
  items = new Map();
  listeners = new Map();
  stubBrowser();
});
const write = (place: string, words: string) => ({ place, words, seen: null });

test("words come back at their own place on the next page, until they are dropped", async () => {
  const page = await openPage();
  const first = page.keepDraft(null, write("answer a", "Hal"));
  const known = page.keepDraft(first, write("answer a", "Half"));
  page.keepDraft(null, write("reword a", "Other"));
  const next = await openPage();
  expect(next.findDraft("answer a")?.words).toBe("Half");
  expect(next.findDraft("reword a")?.words).toBe("Other");
  expect(next.findDraft("answer b")).toBeUndefined();
  next.dropDraft(known);
  expect((await openPage()).findDraft("answer a")).toBeUndefined();
  expect(items.size).toBe(1);
});

test("two tabs with the same draft keep the words of both", async () => {
  const one = await openPage();
  const known = one.keepDraft(null, write("answer a", "Start"));
  const two = await openPage();
  const read = two.findDraft("answer a") ?? null;
  one.keepDraft(known, write("answer a", "Start, one"));
  // The browser tells the other tab.
  const [key, value] = [...items][0] ?? [];
  const stop = two.listen(() => undefined);
  listeners.get("storage")?.({ key, newValue: value });
  two.keepDraft(read, write("answer a", "Start, two"));
  // One that began in the other tab is not taken over.
  const begun = JSON.stringify({ id: "x", at: 1, ...write("answer b", "Only there") });
  listeners.get("storage")?.({ key: "parked-draft:x", newValue: begun });
  expect(two.findDraft("answer b")).toBeUndefined();
  stop();
  expect([...items.values()].map((item) => (JSON.parse(item) as { words: string }).words).sort()).toEqual(["Start, one", "Start, two"]);
  expect(two.findDraft("answer a")?.words).toBe("Start, two");
});

test.each(["full", "missing"])("with a storage that is %s, words live as long as the page and it asks before it goes", async (kind) => {
  if (kind === "full") stubBrowser({ isFull: true });
  else vi.stubGlobal("localStorage", undefined);
  const page = await openPage();
  const known = page.keepDraft(null, write("answer a", "Half"));
  expect(page.findDraft("answer a")?.words).toBe("Half");
  expect(listeners.has("beforeunload")).toBe(true);
  page.dropDraft(known);
  expect(page.findDraft("answer a")).toBeUndefined();
  expect(listeners.has("beforeunload")).toBe(false);
});

test("log out leaves nothing behind, and nothing else is touched", async () => {
  items.set("exercise-draft:x", "code");
  items.set("parked-draft:broken", "{");
  const page = await openPage();
  page.keepDraft(null, write("answer a", "Half"));
  page.clearDrafts();
  expect([...items.keys()]).toEqual(["exercise-draft:x"]);
});

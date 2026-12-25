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
  expect([...items.values()].join()).not.toMatch(/Half|{/);
  expect(items.get("exercise-draft:x")).toBe("code");
});

test("a tab that is still open after a log out keeps nothing in the browser", async () => {
  const [here, there] = [await openPage(), await openPage()];
  const known = there.keepDraft(null, write("answer a", "Half"));
  const stop = there.listen(() => undefined);
  here.clearDrafts();
  // Also before the browser tells it, and when it opens another screen.
  const more = there.keepDraft(known, write("answer a", "Half a"));
  for (const [key, newValue] of items) listeners.get("storage")?.({ key, newValue });
  there.keepDraft(more, write("answer a", "Half an answer"));
  stop();
  there.listen(() => undefined)();
  there.keepDraft(null, write("answer b", "Other"));
  here.keepDraft(null, write("answer b", "Here too"));
  expect([...items.values()].join()).not.toMatch(/Half|Other|Here/);
  // It lives as long as that page, which asks before it goes.
  expect(there.findDraft("answer b")?.words).toBe("Other");
  expect(listeners.has("beforeunload")).toBe(true);
  // After the next login all is as before.
  (await openPage()).keepDraft(null, write("answer a", "New"));
  expect((await openPage()).findDraft("answer a")?.words).toBe("New");
});

test("a draft that cannot be read is removed when it is met", async () => {
  items.set("exercise-draft:x", "code");
  items.set("parked-draft:broken", "{");
  items.set("parked-draft:old", JSON.stringify({ words: "No place" }));
  const page = await openPage();
  page.keepDraft(null, write("answer a", "Half"));
  expect([...items.keys()].filter((key) => /broken|old/.test(key))).toEqual([]);
  expect(items.size).toBe(2);
});

test("a draft keeps its id and what was sent under it, until it becomes another one", async () => {
  const page = await openPage();
  const first = page.keepDraft(null, write("park", "Why"));
  page.noteSent(first, "Why");
  // A reload, and other words for the next try.
  const next = await openPage();
  const read = next.findDraft("park") ?? null;
  const again = next.keepDraft(read, write("park", "Why so"));
  expect(again).toMatchObject({ id: first.id, sent: "Why" });
  // Emptied and typed in anew, it is still the same one.
  next.dropDraft(again);
  expect(items.size).toBe(0);
  const anew = next.keepDraft({ ...again, words: "" }, write("park", "How"));
  expect(anew).toMatchObject({ id: first.id, sent: "Why" });
  const other = next.renewDraft(anew);
  expect(other.id).not.toBe(first.id);
  expect(other.sent).toBeUndefined();
  expect(items.size).toBe(1);
  expect((await openPage()).findDraft("park")).toMatchObject({ id: other.id, words: "How" });
});

test("words for a quiz are kept and told at log out, but are no words about a question that is parked", async () => {
  const page = await openPage();
  const place = page.placeOf.quiz("quiz-a", "2027-01-05-1");
  const known = page.keepDraft(null, write(place, "One by one"));
  const [waiting] = page.readWaiting();
  expect(waiting && page.askedIn(waiting)).toEqual({ kind: "quiz", id: "quiz-a", questionId: "2027-01-05-1" });
  expect(page.parkedDrafts()).toEqual([]);
  expect((await openPage()).findDraft(place)?.words).toBe("One by one");
  page.dropDraft(known);
  expect(page.readWaiting()).toEqual([]);
});

test("words of a quiz that turn out to be saved go, also those of another tab, but no others", async () => {
  const page = await openPage();
  const place = page.placeOf.quiz("quiz-a", "2027-01-05-1");
  page.keepDraft(null, write(place, " Mine "));
  page.keepDraft(null, write(place, "Mine"));
  page.keepDraft(null, write(place, "Another"));
  page.keepDraft(null, write(page.placeOf.quiz("quiz-b", "2027-01-05-1"), "Mine"));
  page.dropSavedDrafts(place, "Mine");
  expect(page.readWaiting().map(({ words }) => words).sort()).toEqual(["Another", "Mine"]);
  expect(items.size).toBe(2);
  // Typed in another tab since this page looked.
  (await openPage()).keepDraft(null, write(place, "Mine"));
  page.dropSavedDrafts(place, "Mine");
  expect(items.size).toBe(2);
});

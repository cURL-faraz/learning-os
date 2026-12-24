import { beforeEach, expect, test, vi } from "vitest";
import type { OwnNotes } from "@/notes";

const replies = vi.hoisted((): { text: string; answer: () => void }[] => []);
let version = 0;
vi.mock("./actions", () => ({
  saveOwnNotes: ({ text }: OwnNotes) =>
    new Promise((resolve) => { replies.push({ text, answer: () => { resolve({ isSaved: true, latest: { text, version: ++version } }); } }); }),
}));

let items: Map<string, string>;
beforeEach(() => {
  items = new Map();
  replies.length = 0;
  version = 0;
  vi.stubGlobal("localStorage", new Proxy({}, {
    ownKeys: () => [...items.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    get: (_, name) =>
      ({
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      })[String(name)],
  }));
  vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined });
});
/** A tab of its own, with the same storage. */
async function openTab() {
  vi.resetModules();
  return { ...(await import("./keepers")), ...(await import("../parked/drafts")) };
}
const nothing = { text: "", version: 0 };
const kept = () => [...items].filter(([key]) => key.startsWith("parked-draft:")).map(([, value]) => (JSON.parse(value) as { words: string }).words);

test("a late reply to an older page leaves the draft of the newer one", async () => {
  const old = (await openTab()).keeperOf("queues", nothing);
  old.write("one");
  void old.save();
  const next = (await openTab()).keeperOf("queues", nothing);
  next.restore();
  next.write("one two");
  replies[0]?.answer();
  await vi.waitFor(() => { expect(old.read().state).toBe("saved"); });
  expect(kept()).toEqual(["one two"]);
});

test("two tabs keep a draft each, and a third finds both", async () => {
  const [one, two] = [await openTab(), await openTab()];
  one.keeperOf("queues", nothing).write("first");
  two.keeperOf("queues", nothing).write("second");
  expect(kept()).toEqual(["first", "second"]);
  const third = await openTab();
  third.keeperOf("queues", nothing).restore();
  expect(third.keeperOf("queues", nothing).read().other).not.toBeNull();
});

test("one page shares one keeper, and a log out clears it with its draft", async () => {
  const tab = await openTab();
  const keeper = tab.keeperOf("queues", nothing);
  keeper.write("mine");
  expect(tab.keeperOf("queues", nothing)).toBe(keeper);
  tab.forgetKeepers();
  tab.clearDrafts();
  expect(kept()).toEqual([]);
  expect(tab.keeperOf("queues", nothing).read().text).toBe("");
});

test("only notes that are not on their way count as unsaved", async () => {
  const tab = await openTab();
  tab.keeperOf("queues", nothing).write("mine");
  expect(tab.unsavedLesson()).toBeNull();
  expect((await openTab()).unsavedLesson()).toBe("queues");
});

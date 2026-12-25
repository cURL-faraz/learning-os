import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OwnNotes } from "@/notes";
import type { Keeper } from "./keeper";

const replies = vi.hoisted((): { text: string; version: number; answer: (reply?: { isSaved: boolean; latest: OwnNotes }) => void; fail: () => void }[] => []);
let version = 0;
vi.mock("./actions", () => ({
  saveOwnNotes: ({ text, version: from }: OwnNotes) =>
    new Promise((resolve, reject) => {
      replies.push({
        text,
        version: from,
        answer: (reply = { isSaved: true, latest: { text, version: ++version } }) => { resolve(reply); },
        fail: () => { reject(new Error("no answer")); },
      });
    }),
}));

let items: Map<string, string>;
// The pause before a save ends in no other test, and which draft is the latest does not depend on how fast this runs.
beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); });
afterEach(() => { vi.useRealTimers(); });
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

/**
 * Two tabs hold different words that could not be saved, and close. Each tries once more to save. A third tab reads the
 * page, finds the drafts and saves, and the learner keeps both whenever asked. `pick` chooses what happens next.
 */
async function closeTwoTabs(tabs: Awaited<ReturnType<typeof openTab>>[], lessonId: string, start: OwnNotes, pick: (count: number) => number) {
  const story: string[] = [];
  const settled = () => new Promise((resolve) => { setImmediate(resolve); });
  let saved = start;
  const texts = ["First words", "Second words"];
  const [third, ...closing] = [...tabs].reverse();
  if (!third) throw new Error("No tab");
  for (const [index, tab] of closing.reverse().entries()) {
    const keeper = tab.keeperOf(lessonId, start);
    keeper.write(texts[index] ?? "");
    void keeper.save();
    replies.pop()?.fail();
    await settled();
    void keeper.save();
    vi.advanceTimersByTime(1);
  }
  const sent = replies.splice(0).map((save, index) => ({ ...save, from: `tab ${index + 1}` }));
  const opened: { page?: OwnNotes; keeper?: Keeper } = {};
  const expectBoth = () => {
    const places = [saved.text, ...kept()].join("|");
    for (const text of texts) if (!places.includes(text)) throw new Error(`"${text}" is lost: ${story.join(", ")}`);
  };
  for (;;) {
    const next: [string, () => void][] = [];
    for (const save of sent) {
      const end = (how: string, then: () => void) => next.push([`the save of ${save.from} ${how}`, () => { sent.splice(sent.indexOf(save), 1); then(); }]);
      // The rule of the server, which has its own test.
      const arrive = () => {
        const isSaved = save.version === saved.version;
        if (isSaved) saved = { text: save.text, version: saved.version + 1 };
        return { isSaved: isSaved || save.text === saved.text, latest: saved };
      };
      end("arrives", () => { save.answer(arrive()); });
      if (save.from === "tab 3") continue;
      end("arrives, and its reply is lost", arrive);
      end("never arrives", () => undefined);
    }
    const { page, keeper } = opened;
    if (!page) next.push(["tab 3 reads the page", () => { opened.page = saved; }]);
    else if (!keeper) next.push(["tab 3 finds the drafts", () => { opened.keeper = third.keeperOf(lessonId, page); opened.keeper.restore(); }]);
    else if (keeper.read().other !== null) next.push(["the learner keeps both", () => { keeper.settle("both"); }]);
    const chosen = next[pick(next.length)];
    if (!chosen) break;
    story.push(chosen[0]);
    chosen[1]();
    await settled();
    sent.push(...replies.splice(0).map((save) => ({ ...save, from: "tab 3" })));
    expectBoth();
  }
  for (const text of texts) expect(saved.text, story.join(", ")).toContain(text);
}

test.each([nothing, { text: "Start", version: 1 }])("whatever becomes of the last saves of two closing tabs, neither text is lost (from version $version)", async (start) => {
  const tabs = [await openTab(), await openTab(), await openTab()];
  // Every order, one after the other: the last choice that has another way takes it.
  let choices: { at: number; of: number }[] = [];
  let stories = 0;
  do {
    items.clear();
    replies.length = 0;
    let step = 0;
    await closeTwoTabs(tabs, `queues-${stories}`, start, (of) => {
      const at = (choices[step] ??= { at: 0, of }).at;
      step++;
      return at;
    });
    choices = choices.slice(0, step);
    while (choices.length && (choices.at(-1)?.at ?? 0) + 1 >= (choices.at(-1)?.of ?? 0)) choices.pop();
    const last = choices.at(-1);
    if (last) last.at++;
    stories++;
  } while (choices.length);
  expect(stories).toBeGreaterThan(500);
});

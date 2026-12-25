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

type Choice = Parameters<Keeper["settle"]>[0];
/**
 * Two tabs hold different words that could not be saved, and close. Each tries once more to save. A third tab reads the
 * page, finds the drafts and saves, and the learner makes the same choice whenever asked. The first save after that may
 * fail. Then a fourth tab opens. `pick` chooses what happens next.
 */
async function closeTwoTabs(tabs: Awaited<ReturnType<typeof openTab>>[], lessonId: string, start: OwnNotes, choice: Choice, pick: (count: number) => number) {
  const story: string[] = [];
  const settled = () => new Promise((resolve) => { setImmediate(resolve); });
  let saved = start;
  const texts = ["First words", "Second words"];
  const [fourth, third, ...closing] = [...tabs].reverse();
  if (!third || !fourth) throw new Error("No tab");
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
  /** What must be in the saved notes or a draft: now, and once the settled text is saved, when the learner let go of the rest. */
  const wanted: { now: string[]; afterSave?: string[] } = { now: texts };
  const noteSaved = () => {
    wanted.now = wanted.afterSave ?? wanted.now;
    delete wanted.afterSave;
  };
  const answered = new Set<string>();
  const failed: string[] = [];
  const opened: { page?: OwnNotes; keeper?: Keeper } = {};
  // The rule of the server, which has its own test.
  const arrive = (save: OwnNotes) => {
    const isSaved = save.version === saved.version;
    if (isSaved) saved = { text: save.text, version: saved.version + 1 };
    return { isSaved: isSaved || save.text === saved.text, latest: saved };
  };
  const expectAll = () => {
    const places = [saved.text, ...kept()].join("|");
    for (const text of wanted.now) if (!places.includes(text)) throw new Error(`"${text}" is lost: ${story.join(", ")}`);
  };
  const expectNoFalseQuestion = (keeper: Keeper, page: OwnNotes) => {
    const { other, origin } = keeper.read();
    if (other === null || origin !== "earlier") return;
    if (answered.has(other)) throw new Error(`"${other}" is offered again: ${story.join(", ")}`);
    if (other === page.text) throw new Error(`"${other}" is saved, and called not saved: ${story.join(", ")}`);
  };
  const settle = (keeper: Keeper) => {
    const { text, other, origin } = keeper.read();
    if (other === null) return;
    const isIn = (words: string) => texts.filter((one) => words.includes(one));
    if (choice === "mine" && origin === "elsewhere") wanted.afterSave = isIn(text);
    else if (choice !== "both") wanted.now = isIn(choice === "mine" ? text : other);
    answered.add(other);
    keeper.settle(choice);
  };
  for (;;) {
    const next: [string, () => void][] = [];
    for (const save of sent) {
      const end = (how: string, then: () => void) => next.push([`the save of ${save.from} ${how}`, () => { sent.splice(sent.indexOf(save), 1); then(); }]);
      const isThird = save.from === "tab 3";
      end("arrives", () => {
        const reply = arrive(save);
        if (isThird && reply.isSaved) noteSaved();
        save.answer(reply);
      });
      if (!isThird) {
        end("arrives, and its reply is lost", () => arrive(save));
        end("never arrives", () => undefined);
      } else if (answered.size && !failed.length) end("fails", () => { failed.push(save.text); save.fail(); });
    }
    const { page, keeper } = opened;
    if (!page) next.push(["tab 3 reads the page", () => { opened.page = saved; }]);
    else if (!keeper) next.push(["tab 3 finds the drafts", () => { opened.keeper = third.keeperOf(lessonId, page); opened.keeper.restore(); }]);
    else if (keeper.read().other !== null) next.push([`the learner chooses ${choice}`, () => { settle(keeper); }]);
    const chosen = next[pick(next.length)];
    if (!chosen) break;
    story.push(chosen[0]);
    chosen[1]();
    await settled();
    sent.push(...replies.splice(0).map((save) => ({ ...save, from: "tab 3" })));
    expectAll();
    if (opened.keeper && opened.page) expectNoFalseQuestion(opened.keeper, opened.page);
  }

  story.push("tab 4 opens");
  const page = saved;
  const last = fourth.keeperOf(lessonId, page);
  last.restore();
  do {
    expectNoFalseQuestion(last, page);
    for (const save of replies.splice(0)) {
      const reply = arrive(save);
      if (reply.isSaved) noteSaved();
      save.answer(reply);
    }
    await settled();
    expectNoFalseQuestion(last, page);
    settle(last);
    expectAll();
  } while (replies.length);
  expect(last.read(), story.join(", ")).toMatchObject({ state: "saved", other: null, text: saved.text });
  expect(kept(), story.join(", ")).toEqual([]);
}

test.each([nothing, { text: "Start", version: 1 }].flatMap((start) => (["both", "mine", "other"] as const).map((choice) => [start.version, choice, start] as const)))(
  "whatever becomes of the last saves of two closing tabs, neither text is lost and none is asked about twice (from version %i, %s)",
  async (_, choice, start) => {
    const tabs = [await openTab(), await openTab(), await openTab(), await openTab()];
    // Every order, one after the other: the last choice that has another way takes it.
    let choices: { at: number; of: number }[] = [];
    let stories = 0;
    do {
      items.clear();
      replies.length = 0;
      let step = 0;
      await closeTwoTabs(tabs, `queues-${stories}`, start, choice, (of) => {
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
  },
);

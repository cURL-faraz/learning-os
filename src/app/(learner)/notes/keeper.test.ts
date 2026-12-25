import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OwnNotes } from "@/notes";
import { createKeeper } from "./keeper";
import { longestNotes } from "./limits";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Stands in for the server's rule, which has its own test. */
function server(start: OwnNotes = { text: "", version: 0 }) {
  const state = { saved: start, sent: 0, fails: "" as "" | "before" | "after" };
  const send = ({ text, version }: OwnNotes) => {
    state.sent++;
    if (state.fails === "before") return Promise.reject(new Error("offline"));
    const isSaved = version === state.saved.version;
    if (isSaved) state.saved = { text, version: version + 1 };
    if (state.fails === "after") return Promise.reject(new Error("no answer"));
    return Promise.resolve({ isSaved: isSaved || state.saved.text === text, latest: state.saved });
  };
  return { state, send };
}
/** Stands in for `parked/drafts.ts`, which has its own test. */
function memory() {
  const all: OwnNotes[] = [];
  const remove = (notes: OwnNotes | null) => { if (notes && all.includes(notes)) all.splice(all.indexOf(notes), 1); };
  /** What one page sees of it. */
  const page = () => {
    let own: OwnNotes | null = null;
    return {
      write: (notes: OwnNotes | null) => {
        remove(own);
        own = notes;
        if (notes) all.unshift(notes);
      },
      find: () => all.filter((one) => one !== own).map((one) => ({ ...one, take: () => { own = one; }, drop: () => { remove(one); } })),
    };
  };
  return { all, page };
}
const open = ({ state, send }: ReturnType<typeof server>, store = memory()) => createKeeper({ saved: state.saved, send, draft: store.page() });

test("it saves once the learner stops writing, and says so", async () => {
  const there = server();
  const keeper = open(there);
  for (const text of ["o", "on", "one"]) {
    keeper.write(text);
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(there.state.sent).toBe(0);
  expect(keeper.read().state).toBe("saving");
  await vi.advanceTimersByTimeAsync(800);
  expect(there.state).toMatchObject({ sent: 1, saved: { text: "one", version: 1 } });
  expect(keeper.read()).toMatchObject({ state: "saved", hasSaved: true });
});

test("words written while a save is on its way are saved after it", async () => {
  const there = server();
  const keeper = open(there);
  keeper.write("one");
  const saving = keeper.save();
  keeper.write("one two");
  expect(await saving).toBe(true);
  expect(there.state.saved).toEqual({ text: "one two", version: 2 });
});

test("a failed save loses nothing, also over a reload, and one that did arrive is no conflict", async () => {
  for (const fails of ["before", "after"] as const) {
    const there = server({ text: "old", version: 3 });
    const draft = memory();
    const keeper = open(there, draft);
    there.state.fails = fails;
    keeper.write("new");
    expect(await keeper.save()).toBe(false);
    expect(keeper.read()).toMatchObject({ text: "new", state: "failed" });
    expect(draft.all).toEqual([{ text: "new", version: 3 }]);
    there.state.fails = "";

    const reloaded = open(there, draft);
    reloaded.restore();
    expect(reloaded.read().text).toBe("new");
    expect(await reloaded.save()).toBe(true);

    keeper.write("newer");
    expect(await keeper.save()).toBe(true);
    expect(there.state.saved.text).toBe("newer");
    expect(draft.all).toEqual([]);
  }
});

test("two tabs: the later save waits for the learner, who can keep both", async () => {
  const there = server({ text: "start", version: 1 });
  const draft = memory();
  const [first, second] = [open(there), open(there, draft)];
  first.write("first");
  await first.save();
  second.write("second");
  expect(await second.save()).toBe(false);
  expect(second.read()).toMatchObject({ text: "second", state: "conflict", other: "first" });
  // Writing on overwrites nothing.
  second.write("second!");
  await vi.advanceTimersByTimeAsync(5000);
  expect(there.state.saved.text).toBe("first");
  // Nor does a reload.
  const reloaded = open(there, draft);
  reloaded.restore();
  expect(await reloaded.save()).toBe(false);
  expect(reloaded.read()).toMatchObject({ text: "second!", other: "first" });
  second.settle("both");
  await vi.runAllTimersAsync();
  expect(there.state.saved.text).toBe("second!\n\nfirst");
  expect(second.read()).toMatchObject({ state: "saved", other: null });
});

test.each([["mine", "second"], ["other", "first"]] as const)("a conflict settled for %s", async (choice, text) => {
  const there = server();
  const [first, second] = [open(there), open(there)];
  first.write("first");
  await first.save();
  second.write("second");
  await second.save();
  second.settle(choice);
  await vi.runAllTimersAsync();
  expect(there.state.saved.text).toBe(text);
  expect(second.read()).toMatchObject({ text, state: "saved", other: null });
});

test("what another tab saved is taken over only when nothing is unsaved", () => {
  const keeper = open(server({ text: "a", version: 1 }));
  keeper.takeOver({ text: "b", version: 2 });
  expect(keeper.read().text).toBe("b");
  keeper.write("mine");
  keeper.takeOver({ text: "c", version: 3 });
  expect(keeper.read().text).toBe("mine");
});

test("a text that is too long is not sent, and saves once it is shorter", async () => {
  const there = server();
  const keeper = open(there);
  keeper.write("x".repeat(longestNotes + 1));
  expect(keeper.read().state).toBe("too-long");
  expect(await keeper.save()).toBe(false);
  expect(there.state.sent).toBe(0);
  keeper.write("x");
  expect(await keeper.save()).toBe(true);
});

test("a draft that is already saved goes, and makes no conflict later", async () => {
  const there = server({ text: "same", version: 2 });
  const store = memory();
  store.all.push({ text: "same", version: 1 });
  const keeper = open(there, store);
  keeper.restore();
  expect(store.all).toEqual([]);
  keeper.write("same, and more");
  expect(await keeper.save()).toBe(true);
});

test("words that an older page still had on their way are no one else's", async () => {
  const there = server();
  const store = memory();
  store.all.push({ text: "one", version: 0 });
  const next = open(there, store);
  // The older page's save arrives only now.
  there.state.saved = { text: "one", version: 1 };
  next.restore();
  next.write("one two");
  expect(await next.save()).toBe(true);
  expect(there.state.saved.text).toBe("one two");
  expect(store.all).toEqual([]);
});

test.each([["both", "late\n\nearly"], ["mine", "late"], ["other", "early"]] as const)("two drafts: the later goes on, and the earlier one is offered (%s)", async (choice, text) => {
  const there = server();
  const store = memory();
  store.all.push({ text: "late", version: 0 }, { text: "early", version: 0 });
  const keeper = open(there, store);
  keeper.restore();
  await vi.runAllTimersAsync();
  expect(there.state.saved.text).toBe("late");
  expect(keeper.read()).toMatchObject({ state: "saved", other: "early", origin: "earlier" });
  expect(store.all.map(({ text }) => text)).toEqual(["early"]);
  keeper.settle(choice);
  await vi.runAllTimersAsync();
  expect(there.state.saved.text).toBe(text);
  expect(keeper.read()).toMatchObject({ state: "saved", other: null });
  expect(store.all).toEqual([]);
});

test.each([["both", "late\n\nearly"], ["mine", "late"], ["other", "early"]] as const)("a conflict settled for %s is settled for a draft with the very same words, and for no other", async (choice, text) => {
  const there = server();
  const store = memory();
  store.all.push({ text: "late", version: 0 }, { text: "early", version: 0 }, { text: "early ", version: 0 });
  const keeper = open(there, store);
  // The save of the page that wrote it arrives only now.
  there.state.saved = { text: "early", version: 1 };
  keeper.restore();
  await vi.runAllTimersAsync();
  expect(keeper.read()).toMatchObject({ state: "conflict", other: "early", origin: "elsewhere" });
  there.state.fails = "before";
  keeper.settle(choice);
  await vi.runAllTimersAsync();
  expect(keeper.read()).toMatchObject({ text, other: "early ", origin: "earlier" });
  expect(there.state.saved.text).toBe("early");
  expect(store.all.map(({ text }) => text)).toEqual(choice === "other" ? ["early "] : [text, "early "]);
});

test("a draft that the page has as saved is not called unsaved", () => {
  const there = server({ text: "early", version: 1 });
  const store = memory();
  store.all.push({ text: "late", version: 0 }, { text: "early", version: 0 });
  const keeper = open(there, store);
  keeper.restore();
  expect(keeper.read()).toMatchObject({ text: "late", other: null });
  expect(store.all.map(({ text }) => text)).toEqual(["late"]);
});

test("what the server made of the same version is taken over", () => {
  const keeper = open(server({ text: "a\u0007", version: 1 }));
  keeper.takeOver({ text: "a", version: 1 });
  expect(keeper.read().text).toBe("a");
});

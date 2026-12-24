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
function memory() {
  let kept: OwnNotes | null = null;
  return { read: () => kept, write: (notes: OwnNotes | null) => { kept = notes; } };
}
const open = ({ state, send }: ReturnType<typeof server>, draft = memory()) => createKeeper({ saved: state.saved, send, draft });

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
    expect(draft.read()).toEqual({ text: "new", version: 3 });
    there.state.fails = "";

    const reloaded = open(there, draft);
    reloaded.restore();
    expect(reloaded.read().text).toBe("new");
    expect(await reloaded.save()).toBe(true);

    keeper.write("newer");
    expect(await keeper.save()).toBe(true);
    expect(there.state.saved.text).toBe("newer");
    expect(draft.read()).toBeNull();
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

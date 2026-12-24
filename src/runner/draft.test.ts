import { expect, test, vi } from "vitest";
import { readDraft, readHints, saveDraft, saveHints } from "./draft";

const exercise = { id: "count-boxes", starter: "pass\n" };

function stubStorage(): Map<string, string> {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  });
  return items;
}

test("a draft belongs to one exercise", () => {
  stubStorage();
  expect(saveDraft(exercise, "mine")).toBe(true);
  expect(readDraft(exercise)).toEqual({ code: "mine", replaced: null });
  expect(readDraft({ ...exercise, id: "other" })).toEqual({ code: "pass\n", replaced: null });
});

test("a changed starter is shown, and the earlier code is kept until the learner writes", () => {
  stubStorage();
  const changed = { ...exercise, starter: "new\n" };
  saveDraft(exercise, "mine");
  expect(readDraft(changed)).toEqual({ code: "new\n", replaced: { code: "mine", by: "new starter" } });
  expect(readDraft(changed)).toEqual({ code: "new\n", replaced: { code: "mine", by: "new starter" } });
  saveDraft(changed, "mine, again");
  expect(readDraft(changed)).toEqual({ code: "mine, again", replaced: null });
});

test("code that was replaced is kept with the draft until the learner writes", () => {
  stubStorage();
  const kept = { code: "mine", by: "reset" } as const;
  expect(saveDraft(exercise, exercise.starter, kept)).toBe(true);
  expect(readDraft(exercise)).toEqual({ code: "pass\n", replaced: kept });
  // What the learner wrote themselves is what a changed starter keeps, too.
  saveDraft(exercise, "from an attempt", { code: "mine", by: "attempt" });
  expect(readDraft({ ...exercise, starter: "new\n" })).toEqual({ code: "new\n", replaced: { code: "mine", by: "new starter" } });
  saveDraft(exercise, "written");
  expect(readDraft(exercise)).toEqual({ code: "written", replaced: null });
});

test("replaced code that is too long is said, and the new code is saved without it", () => {
  stubStorage();
  expect(saveDraft(exercise, "new", { code: "x".repeat(100_001), by: "attempt" })).toBe(false);
  expect(readDraft(exercise)).toEqual({ code: "new", replaced: null });
});

test("going back to the starter removes the draft", () => {
  const items = stubStorage();
  saveDraft(exercise, "mine");
  expect(saveDraft(exercise, exercise.starter)).toBe(true);
  expect(items.size).toBe(0);
});

test("code that is too long is not saved, and the draft before it stays", () => {
  stubStorage();
  saveDraft(exercise, "mine");
  expect(saveDraft(exercise, "x".repeat(100_001))).toBe(false);
  expect(readDraft(exercise).code).toBe("mine");
});

test.each(["mine", "null", `{"code":1,"starter":"pass"}`])("a stored draft that is %j is ignored", (stored) => {
  stubStorage().set("exercise-draft:count-boxes", stored);
  expect(readDraft(exercise)).toEqual({ code: "pass\n", replaced: null });
});

test("opened hints are counted for each exercise, whatever happens to its draft", () => {
  const items = stubStorage();
  expect(readHints(exercise)).toBe(0);
  saveHints(exercise, 2);
  saveDraft(exercise, exercise.starter);
  expect(readHints({ ...exercise, starter: "new\n" })).toBe(2);
  expect(readHints({ ...exercise, id: "other" })).toBe(0);
  items.set("exercise-hints:count-boxes", "many");
  expect(readHints(exercise)).toBe(0);
});

test("storage that fails costs nothing but the draft", () => {
  const fail = () => {
    throw new Error("full");
  };
  vi.stubGlobal("localStorage", { getItem: fail, setItem: fail, removeItem: fail });
  expect(saveDraft(exercise, "mine")).toBe(false);
  expect(readDraft(exercise).code).toBe("pass\n");
  saveHints(exercise, 1);
  expect(readHints(exercise)).toBe(0);
  vi.unstubAllGlobals();
  expect(readDraft(exercise).code).toBe("pass\n");
});

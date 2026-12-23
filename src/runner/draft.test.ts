import { expect, test, vi } from "vitest";
import { readDraft, saveDraft } from "./draft";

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

test("a draft belongs to one exercise and one version of its starter", () => {
  stubStorage();
  saveDraft(exercise, "mine");
  expect(readDraft(exercise)).toBe("mine");
  expect(readDraft({ ...exercise, starter: "new\n" })).toBe("new\n");
  expect(readDraft({ ...exercise, id: "other" })).toBe("pass\n");
});

test("going back to the starter removes the draft", () => {
  const items = stubStorage();
  saveDraft(exercise, "mine");
  saveDraft(exercise, exercise.starter);
  expect(items.size).toBe(0);
});

test("storage that fails costs nothing but the draft", () => {
  const fail = () => {
    throw new Error("full");
  };
  vi.stubGlobal("localStorage", { getItem: fail, setItem: fail, removeItem: fail });
  saveDraft(exercise, "mine");
  expect(readDraft(exercise)).toBe("pass\n");
  vi.unstubAllGlobals();
  expect(readDraft(exercise)).toBe("pass\n");
});

import { expect, test } from "vitest";
import type { ReviewLesson } from "./review-list";
import { takeIn } from "./take-in";

const question = (id: string, prompt = "p") => ({ id, kind: "short" as const, prompt, options: [], earlier: null, portion: 0 });
const exercise = (id: string) => ({ id, title: id, step: 1, wasSkipped: true });
const lesson = (id: string, questions: ReviewLesson["questions"], exercises: ReviewLesson["exercises"] = []): ReviewLesson => ({
  id,
  title: id,
  questions,
  exercises,
});
const none = () => false;

test("what is solved goes, and what is new comes after the rest", () => {
  const shown = [lesson("a", [question("a1"), question("a2")], [exercise("x")]), lesson("b", [question("b1")])];
  const fresh = [lesson("c", [question("c1")]), lesson("a", [question("a0"), question("a2", "edited")])];
  expect(takeIn(shown, fresh, none)).toEqual([lesson("a", [question("a2", "edited"), question("a0")]), lesson("c", [question("c1")])]);
  expect(takeIn(shown, [], none)).toEqual([]);
});

test("a question in use stays as it is and where it is", () => {
  const shown = [lesson("a", [question("a1")]), lesson("b", [question("b1"), question("b2")], [exercise("x")])];
  const fresh = [lesson("b", [question("b2", "edited"), question("b3")])];
  expect(takeIn(shown, fresh, (id) => id === "b2")).toEqual([lesson("b", [question("b2"), question("b3")])]);
  expect(takeIn(shown, [], (id) => id === "b1")).toEqual([lesson("b", [question("b1")])]);
});

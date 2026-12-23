import { expect, test } from "vitest";
import { readSessionEnd } from "./session-end";

test.each([
  ["a part", "3", 2],
  ["one step", "2", 1],
  ["no part", undefined, null],
  ["behind the learner", "1", null],
  ["the rest of the lesson", "5", null],
  ["past the end", "50", null],
  ["not a step", "-3", null],
  ["words", "soon", null],
  ["given twice", ["3", "4"], null],
])("where a session ends: %s", (_, until, end) => {
  expect(readSessionEnd(until, { step: 1, lastStep: 4 })).toBe(end);
});

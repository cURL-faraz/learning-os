import { expect, test } from "vitest";
import { standingOf } from "./goal";

const message = "Well done.";
const spaceHint = "One space, in front.";

test("a goal with a text is reached by exactly that text", () => {
  const standing = (text: string) => standingOf({ text: " jam", message, spaceHint }, "jam", text, 1);
  expect(standing(" jam")).toBe("reached");
  // The learner has done nothing yet.
  expect(standing("jam")).toBeUndefined();
  expect(standing("  jam")).toBe("near");
  expect(standing("j am")).toBe("near");
  expect(standing("jam ")).toBe("near");
  expect(standing("ham")).toBeUndefined();
  expect(standing("")).toBeUndefined();
});

test("a goal with a token count is reached by any other text with that many tokens", () => {
  const standing = (text: string, tokens: number) => standingOf({ tokens: 2, message, spaceHint }, "jam", text, tokens);
  expect(standing("jam", 2)).toBeUndefined();
  expect(standing("ham", 2)).toBe("reached");
  expect(standing(" jam", 1)).toBe("near");
  expect(standing("ham", 1)).toBeUndefined();
  // Only the start of a long text is cut, so its count is not known.
  expect(standing("a".repeat(1001), 2)).toBeUndefined();
});

test("without a hint nothing is near", () => {
  expect(standingOf({ text: " jam", message }, "jam", "  jam", 2)).toBeUndefined();
});

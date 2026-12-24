import { expect, test } from "vitest";
import { knownScenes } from "@/content";
import { countCharacters, startOf } from "./limit";

test("characters are counted as a reader sees them", () => {
  expect(countCharacters("unbelievable")).toBe(12);
  expect(countCharacters("👋🏽👨‍👩‍👧é")).toBe(3);
});

test("only the first 1,000 characters are cut", () => {
  expect(startOf("a".repeat(1000))).toHaveLength(1000);
  expect(startOf("a".repeat(1_000_000))).toHaveLength(1000);
});

test("the start of a long text never ends inside a character", () => {
  expect(startOf(`a${"👋🏽".repeat(500)}`)).toBe(`a${"👋🏽".repeat(249)}`);
  expect(startOf(`e${"\u0301".repeat(5000)}`)).toHaveLength(1000);
});

test("a lesson can only ask for the count of a text that is cut whole", () => {
  const isAllowed = (text: string) => knownScenes.tokenizer.safeParse({ text: "", guesses: [{ label: "Long", text }] }).success;
  expect(isAllowed("a".repeat(1000))).toBe(true);
  expect(isAllowed("a".repeat(1001))).toBe(false);
  const canCompare = (text: string) => knownScenes["compare-texts"].safeParse({ texts: [{ label: "Long", text }, { label: "Short", text: "a" }] }).success;
  expect(canCompare("a".repeat(1000))).toBe(true);
  expect(canCompare("a".repeat(1001))).toBe(false);
});

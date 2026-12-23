import { encode } from "gpt-tokenizer/encoding/o200k_base";
import { expect, test } from "vitest";
import { tokenizer } from "./ranks";

const tokensOf = (text: string) => tokenizer.cut(text).flatMap(({ tokens }) => tokens);
const idsOf = (text: string) => tokensOf(text).map(({ id }) => id);
const read = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test.each([
  ["unbelievable", 3],
  [" unbelievable", 1],
  ["Agents read tokens", 3],
  [" ".repeat(10), 1],
  ["1234567890", 4],
  ["2024-12-25", 6],
  ["I love learning about tokens.", 6],
  ["Sara is 30", 4],
  ['{"name": "Sara", "age": 30}', 12],
  ["550e8400-e29b-41d4-a716-446655440000", 18],
  ["<|endoftext|>", 7],
  ["", 0],
])("%j is cut into %i tokens", (text, count) => {
  expect(idsOf(text)).toHaveLength(count);
});

test("tokens carry the ids and the text of o200k_base", () => {
  expect(idsOf("Agents read tokens")).toEqual([112240, 1729, 20290]);
  expect(tokensOf("unbelievable").map(({ bytes }) => read(bytes))).toEqual(["un", "bel", "ievable"]);
});

test.each([
  "  two  spaces\tand a tab\n\nand lines \r\n end  ",
  "It's what they'LL do, isn't it?",
  "سلام، من می‌خواهم یاد بگیرم.",
  "👋🏽 Hello 👨‍👩‍👧 — naïve café, 東京, ไทย, नमस्ते",
  "<|endoftext|><|fim_prefix|><|im_start|>",
  "for (let i = 0; i < 10; i++) { a[i] += 0.5; }",
  "ی".repeat(200),
  "\ufeffa byte order mark and \ud800 half a character",
  "a".repeat(1000),
])("%j gives the same tokens as the library's own encoder", (text) => {
  expect(idsOf(text)).toEqual(encode(text.toWellFormed(), { disallowedSpecial: new Set() }));
});

test("the merges of a piece go from single bytes to its tokens, one join at a time", () => {
  const steps = tokenizer.steps("unbelievable");
  const words = steps.map(({ parts }) => parts.map(({ bytes }) => read(bytes)));
  expect(words[0]).toEqual(Array.from("unbelievable"));
  expect(words.at(-1)).toEqual(["un", "bel", "ievable"]);
  expect(words.map(({ length }) => length)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  for (const [i, { parts, joined }] of steps.entries()) {
    expect(parts.every(({ id }) => id < 199998)).toBe(true);
    if (i === 0) {
      expect(joined).toBeUndefined();
      continue;
    }
    // Each step joins the neighbours whose token has the lowest id.
    const before = words[i - 1] ?? [];
    const pairs = before.slice(1).map((word, left) => encode(`${before[left]}${word}`));
    const lowest = Math.min(...pairs.map(([id, ...more]) => (id === undefined || more.length > 0 ? Infinity : id)));
    expect(parts[joined ?? -1]?.id).toBe(lowest);
    expect(words[i]?.[joined ?? -1]).toBe(before.slice(joined, (joined ?? 0) + 2).join(""));
  }
});

test("a character of several bytes starts as those bytes", () => {
  const steps = tokenizer.steps("👋");
  expect(steps[0]?.parts.map(({ bytes }) => [...bytes])).toEqual([[0xf0], [0x9f], [0x91], [0x8b]]);
  expect(steps.at(-1)?.parts).toEqual(tokensOf("👋"));
});

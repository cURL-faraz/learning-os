import { expect, test } from "vitest";
import { explain, isRightToLeft, lookOf, nameOf } from "./look";

const bytes = (text: string) => new TextEncoder().encode(text);
const looks = (...tokens: (string | number[])[]) =>
  lookOf(tokens.map((token) => (typeof token === "string" ? bytes(token) : Uint8Array.from(token))));
const explanations = (...tokens: (string | number[])[]) => looks(...tokens).map(explain);
const names = (...tokens: (string | number[])[]) => looks(...tokens).map(nameOf);

test("spaces, tabs and line breaks become marks, wherever they are", () => {
  expect(looks(" un", "a  b", "\t\n")).toEqual([
    [{ kind: "mark", mark: "space", count: 1 }, { kind: "text", text: "un" }],
    [{ kind: "text", text: "a" }, { kind: "mark", mark: "space", count: 2 }, { kind: "text", text: "b" }],
    [{ kind: "mark", mark: "tab", count: 1 }, { kind: "mark", mark: "line break", count: 1 }],
  ]);
  expect(names(" un", " ".repeat(10), "\n")).toEqual(["1 space, “un”", "10 spaces", "1 line break"]);
});

test("a token with part of a character shows its bytes, and names the character", () => {
  expect(looks([0xf0, 0x9f, 0x91], [0x8b, 0x21])).toEqual([
    [{ kind: "bytes", bytes: ["F0", "9F", "91"], of: "👋", total: 4 }],
    [{ kind: "bytes", bytes: ["8B"], of: "👋", total: 4 }, { kind: "text", text: "!" }],
  ]);
  expect(names([0xf0, 0x9f, 0x91], [0x8b])).toEqual([
    "3 of the 4 bytes of \u2068👋\u2069: F0 9F 91",
    "1 of the 4 bytes of \u2068👋\u2069: 8B",
  ]);
});

test("a character that cannot be seen on its own is named by its code", () => {
  expect(looks("\u200d")).toEqual([[{ kind: "code", code: "U+200D" }]]);
  expect(looks("\u00a0a")).toEqual([[{ kind: "code", code: "U+00A0" }, { kind: "text", text: "a" }]]);
  expect(names([0xe2], [0x80, 0x8d])[0]).toBe("1 of the 3 bytes of a joiner (U+200D): E2");
  expect(names("\u200c", "\u200d", "\u00a0a", "\ufe0f")).toEqual(["a half-space (U+200C)", "a joiner (U+200D)", "a fixed space (U+00A0), “a”", "U+FE0F"]);
  // Between two Persian letters it only shapes them.
  expect(looks("می\u200cخواهم")).toEqual([[{ kind: "text", text: "می\u200cخواهم" }]]);
});

test("a token without a whole character says so", () => {
  expect(explanations([0xf0, 0x9f, 0x91], [0x8b])).toEqual([
    "It holds only 3 of the 4 bytes of \u2068👋\u2069, so it shows no whole character.",
    "It holds only 1 of the 4 bytes of \u2068👋\u2069, so it shows no whole character.",
  ]);
  // The end of 東 and the start of 京.
  expect(explanations([0xe6], [0x9d, 0xb1, 0xe4], [0xba, 0xac])[1]).toBe(
    "It holds only 2 of the 3 bytes of \u2068東\u2069 and 1 of the 3 bytes of \u2068京\u2069, so it shows no whole character.",
  );
});

test("a token with whole characters and a part of another names both", () => {
  expect(explanations([0x20, 0xf0, 0x9f, 0x91], [0x8b, 0x21])).toEqual([
    "It holds a space and 3 of the 4 bytes of \u2068👋\u2069, so \u2068👋\u2069 is not whole here.",
    "It holds 1 of the 4 bytes of \u2068👋\u2069 and “!”, so \u2068👋\u2069 is not whole here.",
  ]);
  expect(explanations([0xe6], [0x9d, 0xb1, 0x20, 0x20, 0xe4], [0xba, 0xac])[1]).toBe(
    "It holds 2 of the 3 bytes of \u2068東\u2069, 2 spaces and 1 of the 3 bytes of \u2068京\u2069, so \u2068東\u2069 and \u2068京\u2069 are not whole here.",
  );
  // The end of one 👋 and the start of the next.
  expect(explanations([0xf0, 0x9f, 0x91], [0x8b, 0x20, 0xf0], [0x9f, 0x91, 0x8b])[1]).toMatch(/, so \u2068👋\u2069 is not whole here\.$/);
});

test("what shows nothing is explained by its plain name, and is not called a character", () => {
  expect(explanations("\u200c", "\u200d", "\u00a0", "\ufe0f")).toEqual([
    "A half-space (U+200C) shows nothing on its own.",
    "A joiner (U+200D) shows nothing on its own.",
    "A fixed space (U+00A0) shows nothing on its own.",
    "U+FE0F shows nothing on its own.",
  ]);
  expect(explanations([0xe2, 0x80], [0x8c])[0]).toBe("It holds only 2 of the 3 bytes of a half-space (U+200C), so the half-space is not whole here.");
  expect(explanations(" un", "un")).toEqual(["The space in front belongs to it.", ""]);
});

test("the first letter decides the direction", () => {
  expect(isRightToLeft("سلام world")).toBe(true);
  expect(isRightToLeft("12 – hello سلام")).toBe(false);
  expect(isRightToLeft("2024")).toBe(false);
});

import { expect, test } from "vitest";
import { isRightToLeft, lookOf, nameOf } from "./look";

const bytes = (text: string) => new TextEncoder().encode(text);
const looks = (...tokens: (string | number[])[]) =>
  lookOf(tokens.map((token) => (typeof token === "string" ? bytes(token) : Uint8Array.from(token))));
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
  expect(names([0xe2], [0x80, 0x8d])[0]).toBe("1 of the 3 bytes of U+200D: E2");
  // Between two Persian letters it only shapes them.
  expect(looks("می\u200cخواهم")).toEqual([[{ kind: "text", text: "می\u200cخواهم" }]]);
});

test("the first letter decides the direction", () => {
  expect(isRightToLeft("سلام world")).toBe(true);
  expect(isRightToLeft("12 – hello سلام")).toBe(false);
  expect(isRightToLeft("2024")).toBe(false);
});

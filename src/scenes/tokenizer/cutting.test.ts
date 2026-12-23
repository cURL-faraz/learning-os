import { expect, test } from "vitest";
import { pieceToShow } from "./cutting";
import { tokenizer } from "./ranks";

const shown = (text: string) => {
  const pieces = tokenizer.cut(text);
  return pieces[pieceToShow(pieces)]?.text;
};

test("the piece to show first has something to join and is short enough to follow", () => {
  expect(shown("I like it")).toBe(" like");
  expect(shown("I am unbelievable")).toBe(" unbelievable");
  expect(shown(`${"-=".repeat(40)} unbelievable`)).toBe(" unbelievable");
});

test("the most tokens win, then the most bytes", () => {
  expect(shown("internationalization unbelievable xyzzy")).toBe("internationalization");
  expect(shown("xyzzy internationalization unbelievable")).toBe(" internationalization");
  expect(shown("internationalization xyzzy")).toBe("internationalization");
});

test("without such a piece, the one with the most tokens is shown", () => {
  expect(shown("a")).toBe("a");
  expect(shown("x".repeat(100))).toBe("x".repeat(100));
});

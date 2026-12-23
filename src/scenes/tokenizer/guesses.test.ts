import { expect, test } from "vitest";
import { readGuess, tidyGuess } from "./guesses";

/** What a guess counts as after it is typed key by key. */
const typed = (keys: string) => readGuess(Array.from(keys).reduce((text, key) => tidyGuess(text + key), ""));

test("a guess is a whole number, in the digits of any keyboard", () => {
  expect(typed("12")).toBe("12");
  expect(typed("۱۲")).toBe("12");
  expect(typed("١٢")).toBe("12");
  expect(typed("１２")).toBe("12");
  expect(typed(" 3 ")).toBe("3");
  expect(typed("007")).toBe("7");
  expect(typed("0")).toBe("0");
  expect(typed("123456")).toBe("123456");
});

test("what comes after a decimal sign is ignored", () => {
  for (const guess of ["2.5", "2.", "۲٫۵", "２．５"]) {
    expect(typed(guess)).toBe("2");
    expect(readGuess(tidyGuess(guess))).toBe("2");
  }
});

test.each(["", " ", ".", ".5", "-3", "−3", "1e3", "1,000", "2,5", "1 2", "3 tokens", "two", "½"])("%j is no whole number, and is not made into one", (guess) => {
  expect(typed(guess)).toBeUndefined();
  expect(readGuess(tidyGuess(guess))).toBeUndefined();
});

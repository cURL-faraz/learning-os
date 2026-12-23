import { expect, test } from "vitest";
import { readGuess } from "./guesses";

test("a guess keeps only digits, and Persian and Arabic ones count", () => {
  expect(readGuess("12")).toBe("12");
  expect(readGuess("۱۲")).toBe("12");
  expect(readGuess("١٢")).toBe("12");
  expect(readGuess(" 3 tokens")).toBe("3");
  expect(readGuess("-2.5")).toBe("25");
  expect(readGuess("123456")).toBe("1234");
  expect(readGuess("007")).toBe("7");
  expect(readGuess("0")).toBe("0");
});

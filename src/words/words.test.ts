import { expect, test } from "vitest";
import { count, inDigits } from "./index";

test("an amount has its word in the right form, and large ones a comma", () => {
  expect(count(1, "step")).toBe("1 step");
  expect(count(0, "step")).toBe("0 steps");
  expect(count(55_000, "token")).toBe("55,000 tokens");
  expect(inDigits(1000)).toBe("1,000");
});

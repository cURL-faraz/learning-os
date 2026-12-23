import { expect, test } from "vitest";
import { knownScenes } from "@/content";
import { historyCost, limits } from "./history";

test("10 calls that each add 1,000 tokens send 55,000 with the whole history, and 10,000 once", () => {
  const { sent, total, once } = historyCost(10, 1000);
  expect(sent).toEqual([1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10_000]);
  expect(total).toBe(55_000);
  expect(once).toBe(10_000);
});

test.each([
  [1, 1000, [1000], 1000, 1000],
  [2, 500, [500, 1000], 1500, 1000],
  [3, 300, [300, 600, 900], 1800, 900],
  [4, 7, [7, 14, 21, 28], 70, 28],
])("%d calls of %d tokens, worked out by hand", (calls, added, sent, total, once) => {
  expect(historyCost(calls, added)).toEqual({ sent, total, once });
});

test("the total is a × n(n + 1) / 2 for everything the sliders and a lesson allow", () => {
  for (let calls = 1; calls <= 20; calls++) {
    for (const added of [1, 99, 100, 300, 1000, 4900, 5000]) {
      const { sent, total, once } = historyCost(calls, added);
      expect(sent).toHaveLength(calls);
      expect(total).toBe((added * calls * (calls + 1)) / 2);
      expect(once).toBe(added * calls);
    }
  }
});

test("a lesson can start the sliders exactly where they can go", () => {
  const isAllowed = (calls: number, tokensPerCall: number) => knownScenes["history-cost"].safeParse({ calls, tokensPerCall }).success;
  const { calls, fewestTokens, mostTokens, tokenStep } = limits;
  expect(isAllowed(1, fewestTokens)).toBe(true);
  expect(isAllowed(calls, mostTokens)).toBe(true);
  expect(isAllowed(calls + 1, mostTokens)).toBe(false);
  expect(isAllowed(calls, mostTokens + tokenStep)).toBe(false);
  expect(isAllowed(1, fewestTokens - tokenStep)).toBe(false);
  expect(isAllowed(1, fewestTokens + tokenStep / 2)).toBe(false);
});

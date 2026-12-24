import { expect, test } from "vitest";
import { knownScenes } from "@/content";
import { historyCost, mostCalls, rangeFrom } from "./history";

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
    for (const added of [1, 99, 100, 300, 1000, 5000, 10_000]) {
      const { sent, total, once } = historyCost(calls, added);
      expect(sent).toHaveLength(calls);
      expect(total).toBe((added * calls * (calls + 1)) / 2);
      expect(once).toBe(added * calls);
    }
  }
});

test("the slider for tokens goes to twice where the lesson starts, and the chart fits the largest bar", () => {
  expect(rangeFrom(1000)).toEqual({ fewest: 100, most: 2000, step: 100, top: 40_000 });
  expect(rangeFrom(100)).toEqual({ fewest: 100, most: 200, step: 100, top: 4000 });
  expect(rangeFrom(5000)).toEqual({ fewest: 100, most: 10_000, step: 100, top: 200_000 });
});

test("a lesson can start the sliders only where they can stand", () => {
  const isAllowed = (calls: number, tokensPerCall: number) => knownScenes["history-cost"].safeParse({ calls, tokensPerCall }).success;
  const { fewest, step } = rangeFrom(1000);
  expect(isAllowed(1, fewest)).toBe(true);
  expect(isAllowed(mostCalls, fewest)).toBe(true);
  expect(isAllowed(mostCalls + 1, fewest)).toBe(false);
  expect(isAllowed(1, fewest - step)).toBe(false);
  expect(isAllowed(1, fewest + step / 2)).toBe(false);
});

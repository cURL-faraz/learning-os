import { expect, test } from "vitest";
import { compareCounts } from "./compare";

const compare = (counts: Record<string, number>) => compareCounts(Object.entries(counts).map(([label, tokens]) => ({ label, tokens })));

test("each text is compared with the one that takes the fewest tokens", () => {
  expect(compare({ English: 6, Persian: 12 })).toEqual(["Persian: 2 times as many tokens as English, 6 more."]);
  expect(compare({ English: 12, Persian: 6 })).toEqual(["English: 2 times as many tokens as Persian, 6 more."]);
  expect(compare({ A: 10, B: 4, C: 6 })).toEqual(["A: 2.5 times as many tokens as B, 6 more.", "C: 1.5 times as many tokens as B, 2 more."]);
});

test("a rounded number says that it is one", () => {
  expect(compare({ A: 3, B: 5 })).toEqual(["B: about 1.7 times as many tokens as A, 2 more."]);
  // 2.98 is not quite 3.
  expect(compare({ A: 50, B: 149 })).toEqual(["B: about 3 times as many tokens as A, 99 more."]);
});

test("a small difference is only counted", () => {
  expect(compare({ A: 6, B: 7 })).toEqual(["B: 1 more token than A."]);
  expect(compare({ A: 100, B: 149 })).toEqual(["B: 49 more tokens than A."]);
});

test("equal counts are equal", () => {
  expect(compare({ A: 6, B: 6 })).toEqual(["B: as many tokens as A."]);
  expect(compare({ A: 6, B: 6, C: 12 })).toEqual(["B: as many tokens as A.", "C: 2 times as many tokens as A, 6 more."]);
});

test("an empty text is left out, and one text alone has nothing to compare with", () => {
  expect(compare({ A: 6, B: 12, Yours: 0 })).toEqual(["B: 2 times as many tokens as A, 6 more."]);
  expect(compare({ A: 6, B: 0 })).toEqual([]);
  expect(compare({ A: 0, B: 0 })).toEqual([]);
});

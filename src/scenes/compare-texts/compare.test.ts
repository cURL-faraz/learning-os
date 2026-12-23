import { expect, test } from "vitest";
import { askFor, compareCounts } from "./compare";

const compare = (counts: Record<string, number>) => compareCounts(Object.entries(counts).map(([label, tokens]) => ({ label, tokens })));

test("each text is compared with the one that takes the fewest tokens", () => {
  expect(compare({ English: 6, Persian: 12 })).toEqual(["Persian: 2 times as many tokens as English, 12 instead of 6."]);
  expect(compare({ English: 12, Persian: 6 })).toEqual(["English: 2 times as many tokens as Persian, 12 instead of 6."]);
  expect(compare({ A: 10, B: 4, C: 6 })).toEqual(["A: 2.5 times as many tokens as B, 10 instead of 4.", "C: 1.5 times as many tokens as B, 6 instead of 4."]);
});

test("a rounded number says that it is one", () => {
  expect(compare({ A: 3, B: 5 })).toEqual(["B: about 1.7 times as many tokens as A, 5 instead of 3."]);
  // 2.98 is not quite 3.
  expect(compare({ A: 50, B: 149 })).toEqual(["B: about 3 times as many tokens as A, 149 instead of 50."]);
});

test("a small difference is only counted", () => {
  expect(compare({ A: 6, B: 7 })).toEqual(["B: 1 more token than A, 7 instead of 6."]);
  expect(compare({ A: 1000, B: 1490 })).toEqual(["B: 490 more tokens than A, 1,490 instead of 1,000."]);
});

test("equal counts are equal", () => {
  expect(compare({ A: 6, B: 6 })).toEqual(["B: 6 tokens, as many as A."]);
  expect(compare({ A: 6, B: 6, C: 12 })).toEqual(["B: 6 tokens, as many as A.", "C: 2 times as many tokens as A, 12 instead of 6."]);
});

test("an empty text is left out, and one text alone has nothing to compare with", () => {
  expect(compare({ A: 6, B: 12, Yours: 0 })).toEqual(["B: 2 times as many tokens as A, 12 instead of 6."]);
  expect(compare({ A: 6, B: 0 })).toEqual([]);
  expect(compare({ A: 0, B: 0 })).toEqual([]);
});

test("without a comparison the scene says why", () => {
  expect(askFor(0)).toBe("Write something in two fields to compare them.");
  expect(askFor(1)).toBe("1 text is too long to compare. Only its start is counted, so make it shorter.");
  expect(askFor(3)).toBe("3 texts are too long to compare. Only their starts are counted, so make them shorter.");
});

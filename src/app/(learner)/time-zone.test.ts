import { expect, test } from "vitest";
import { localDay, shownDay, whenIs } from "./time-zone";

test.each([
  ["Pacific/Auckland", "2026-03-02"],
  ["America/New_York", "2026-03-01"],
  ["not/a-zone", "2026-03-01"],
  [undefined, "2026-03-01"],
])("the day in %s", (zone, day) => {
  expect(localDay(new Date("2026-03-01T20:00:00Z"), zone)).toBe(day);
});

test.each([
  ["2026-12-30", "tomorrow"],
  ["2026-12-31", "on Thursday"],
  ["2027-01-04", "on Monday"],
  ["2027-01-05", "on 5 January"],
  ["2028-02-29", "on 29 February 2028"],
])("when %s is, on 29 December 2026", (day, words) => {
  expect(whenIs(day, "2026-12-29")).toBe(words);
});

test("a day in full", () => {
  expect(shownDay("2026-03-01")).toBe("1 March 2026");
});

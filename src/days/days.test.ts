import { expect, test } from "vitest";
import { addDays, dayIn, daysBetween } from "./index";

test.each([
  ["Pacific/Auckland", "2026-03-02"],
  ["America/New_York", "2026-03-01"],
  ["not/a-zone", "2026-03-01"],
  [undefined, "2026-03-01"],
])("the day in %s", (zone, day) => {
  expect(dayIn(zone)(new Date("2026-03-01T20:00:00Z"))).toBe(day);
});

test("a day ends at the learner's midnight, also when the clocks change", () => {
  const day = dayIn("Europe/Paris");
  // Summer time starts in the night of 29 March 2026, and ends in the one of 25 October.
  expect(["2026-03-28T22:59:59Z", "2026-03-28T23:00:00Z", "2026-03-29T21:59:59Z", "2026-03-29T22:00:00Z"].map((at) => day(new Date(at)))).toEqual([
    "2026-03-28", "2026-03-29", "2026-03-29", "2026-03-30",
  ]);
  expect(day(new Date("2026-10-25T22:59:59Z"))).toBe("2026-10-25");
});

test("days are counted on the calendar, whatever their length", () => {
  expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
  expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
  expect(daysBetween("2026-03-01", "2026-03-01")).toBe(0);
  expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
  expect(addDays("2027-12-31", 60)).toBe("2028-02-29");
});

import { expect, test } from "vitest";
import { localDay } from "./time-zone";

test.each([
  ["Pacific/Auckland", "2026-03-02"],
  ["America/New_York", "2026-03-01"],
  ["not/a-zone", "2026-03-01"],
  [undefined, "2026-03-01"],
])("the day in %s", (zone, day) => {
  expect(localDay(new Date("2026-03-01T20:00:00Z"), zone)).toBe(day);
});

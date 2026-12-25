import { expect, test } from "vitest";
import { describeLeft, momentOf } from "./time-left";

test.each([
  [600_000, "10 minutes left", "start"],
  [540_001, "10 minutes left", "start"],
  [300_001, "6 minutes left", "start"],
  [300_000, "5 minutes left", "half"],
  [60_001, "2 minutes left", "half"],
  [60_000, "About a minute left", "last-minute"],
  [30_000, "Less than a minute left", "last-minute"],
  [0, "Time is up", "up"],
  [-9_000_000, "Time is up", "up"],
])("%i ms", (left, words, moment) => {
  expect([describeLeft(left), momentOf(left, 10)]).toEqual([words, moment]);
});

import { expect, test } from "vitest";
import { planReview, portionOf } from "./index";

const [quick, short] = ["single", "short"] as const;

test("a review takes a minute for a choice and two for an answer in words", () => {
  expect(planReview([quick, short, "multiple"], 25)).toEqual({ questions: 3, minutes: 4, isPart: false });
  expect(planReview([], 25)).toEqual({ questions: 0, minutes: 0, isPart: false });
});

test("it never takes longer than the time there is, and keeps the order", () => {
  expect(planReview(Array.from({ length: 8 }, () => short), 10)).toEqual({ questions: 5, minutes: 10, isPart: true });
  expect(planReview([...Array.from({ length: 9 }, () => quick), short, quick], 10)).toEqual({ questions: 9, minutes: 9, isPart: true });
});

test("however much waits, the first portion is small", () => {
  const many = Array.from({ length: 200 }, () => quick);
  for (const minutes of [null, 10, 90]) expect(planReview(many, minutes)).toEqual({ questions: 10, minutes: 10, isPart: true });
});

test("what was reviewed today already counts for the portion, in number and in time", () => {
  const many = Array.from({ length: 30 }, () => quick);
  expect(planReview(many, 25, [quick, short, quick])).toEqual({ questions: 7, minutes: 7, isPart: true });
  expect(planReview(many, 10, Array.from({ length: 4 }, () => short))).toEqual({ questions: 2, minutes: 2, isPart: true });
  expect(planReview(many, 90, many.slice(0, 10))).toEqual({ questions: 0, minutes: 0, isPart: true });
  expect(planReview(many, null, many)).toEqual({ questions: 0, minutes: 0, isPart: true });
});

test("after the first portion the others have ten each", () => {
  expect([0, 4, 5, 14, 15, 24, 25].map((place) => portionOf(place, 5))).toEqual([0, 0, 1, 1, 2, 2, 3]);
});

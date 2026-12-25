import type { Question } from "@/content";

export interface ReviewPlan {
  /** How many to propose now. */
  questions: number;
  /** About how long they take. */
  minutes: number;
  /** More questions wait after these. */
  isPart: boolean;
}

/** So that the screen stays calm after weeks away. */
const PORTION = 10;
const minutesOf = (kind: Question["kind"]) => (kind === "short" ? 2 : 1);

/**
 * How many of these questions to propose, from the first on: a small portion, and no more than fits the
 * time. What was reviewed today is a part of it, so that a day has one portion.
 */
export function planReview(kinds: readonly Question["kind"][], time: number | null, reviewed: readonly Question["kind"][] = []): ReviewPlan {
  const spent = reviewed.reduce((sum, kind) => sum + minutesOf(kind), 0);
  let [questions, minutes] = [0, 0];
  for (const kind of kinds.slice(0, Math.max(0, PORTION - reviewed.length))) {
    if (time !== null && spent + minutes + minutesOf(kind) > time) break;
    questions++;
    minutes += minutesOf(kind);
  }
  return { questions, minutes, isPart: questions < kinds.length };
}

/** Which portion the question at this place is in, both counted from 0, when the first portion has this many. */
export const portionOf = (place: number, first: number) => Math.max(0, Math.floor((place - first) / PORTION) + 1);

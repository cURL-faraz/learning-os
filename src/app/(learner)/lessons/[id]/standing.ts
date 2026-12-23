import type { Feedback, PartView } from "./lesson-view";

/** How the learner stands in a lesson as the vault has it now: each exercise and question, by id. */
export interface Standing {
  isDone: boolean;
  exercises: Record<string, { state: "passed" | "skipped" | "left"; isToReview: boolean }>;
  /** The result is the one of the latest answer, or null when there is none yet. */
  questions: Record<string, { result: Feedback["result"] | null; isToReview: boolean }>;
}

/** True when this part still holds the lesson back. One that the vault no longer has does not. */
export function isLeft(part: PartView, { exercises, questions }: Standing): boolean {
  if (part.kind === "exercise") return exercises[part.exercise.id]?.state === "left";
  return part.kind === "question" && questions[part.question.id]?.result === null;
}

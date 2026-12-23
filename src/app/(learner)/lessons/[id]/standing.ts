import type { Feedback, PartView } from "./lesson-view";

/**
 * How the learner stands in a lesson as the vault has it now: each exercise and question, by id. The
 * progress module decides the states; `left` holds the lesson back.
 */
export interface Standing {
  isDone: boolean;
  /** The last step was seen. */
  isEndSeen: boolean;
  exercises: Record<string, { state: "passed" | "skipped" | "left"; isToReview: boolean }>;
  /** The result is the one of the latest answer, or null when there is none that fits. */
  questions: Record<string, { state: "answered" | "left"; result: Feedback["result"] | null; isToReview: boolean }>;
}

/** The element of an exercise or a question on its step, for the list of what is left to go to. */
export function elementIdOf(part: PartView): string | undefined {
  if (part.kind === "exercise") return `exercise-${part.exercise.id}`;
  return part.kind === "question" ? `question-${part.question.id}` : undefined;
}

/**
 * True when a page that shows its last step, and has saved that, is not at the end of the lesson as it is
 * now: there are steps after it, or something is left that the page does not have.
 */
export function isPageOutdated(steps: readonly { core: PartView[] }[], standing: Standing): boolean {
  if (standing.isDone) return false;
  const leftHere = steps.flatMap(({ core }) => core).filter((part) => isLeft(part, standing)).length;
  const all = [...Object.values(standing.exercises), ...Object.values(standing.questions)];
  return !standing.isEndSeen || leftHere === 0 || leftHere < all.filter(({ state }) => state === "left").length;
}

/** True when this part still holds the lesson back. One that the vault no longer has does not. */
export function isLeft(part: PartView, { exercises, questions }: Standing): boolean {
  if (part.kind === "exercise") return exercises[part.exercise.id]?.state === "left";
  return part.kind === "question" && questions[part.question.id]?.state === "left";
}

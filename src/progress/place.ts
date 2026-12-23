import type { Lesson } from "@/content";

/** A step as a page showed it. The lesson may have been edited since. */
export interface ShownStep {
  /** Counted from 0. */
  index: number;
  title: string;
}

/** Where to go on in a lesson as it is now. Steps are counted from 0. */
export interface Place {
  /** The step to open. A done lesson that was left at its end opens at the beginning. */
  step: number;
  /** The last step with something left to do. */
  lastStep: number;
  /** How many exercises are left once every step was reached. 0 while there are steps to see. */
  exercisesLeft: number;
}

export interface SavedPlace {
  trail: readonly string[];
  endTrail: readonly string[] | null;
  doneAt: Date | null;
}

/** The titles up to and including this step. */
export function trailTo(lesson: Lesson, step: number): string[] {
  return lesson.steps.slice(0, step + 1).map(({ title }) => title);
}

/**
 * The one rule for where to go on: the step that was left, or, when every step was reached and only
 * exercises are left, the step of the first unfinished one.
 */
export function placeIn(lesson: Lesson, saved: SavedPlace, isFinished: (exerciseId: string) => boolean): Place {
  const lastStep = lesson.steps.length - 1;
  const step = stepOf(lesson, saved.trail);
  if (saved.doneAt) return { step: step === lastStep ? 0 : step, lastStep, exercisesLeft: 0 };
  const left = hasReachedEnd(lesson, saved)
    ? lesson.steps.flatMap(({ core }, index) =>
        core.flatMap((part) => (part.kind === "exercise" && !isFinished(part.exercise.id) ? index : [])),
      )
    : [];
  return { step: left[0] ?? step, lastStep: left.at(-1) ?? lastStep, exercisesLeft: left.length };
}

/** False again when steps were added after the one that was the last. */
export function hasReachedEnd(lesson: Lesson, { endTrail }: Pick<SavedPlace, "endTrail">): boolean {
  return endTrail !== null && stepOf(lesson, endTrail) === lesson.steps.length - 1;
}

/** Finds a shown step in the lesson as it is now, or the closest place when it is gone. */
export function findStep(lesson: Lesson, { index, title }: ShownStep): { step: number; isGone: boolean } {
  const found = nearest(lesson, title, index);
  return { step: found ?? Math.max(0, Math.min(index, lesson.steps.length - 1)), isGone: found === undefined };
}

/**
 * Finds a saved place in the lesson as it is now. Steps have no ids, so they are known by title. When
 * the step itself is gone or renamed, the place is right after the nearest earlier step that is still
 * there. When none is, the same number of steps in. With two equal titles, the nearest one counts.
 */
function stepOf(lesson: Lesson, trail: readonly string[]): number {
  const last = lesson.steps.length - 1;
  for (let index = trail.length - 1; index >= 0; index--) {
    const found = nearest(lesson, trail[index] ?? "", index);
    if (found !== undefined) return Math.min(index === trail.length - 1 ? found : found + 1, last);
  }
  return Math.min(Math.max(trail.length - 1, 0), last);
}

function nearest(lesson: Lesson, title: string, index: number): number | undefined {
  return lesson.steps
    .flatMap((step, position) => (step.title === title ? position : []))
    .sort((a, b) => Math.abs(a - index) - Math.abs(b - index))[0];
}

import type { Lesson, Part } from "@/content";

/** A step as a page showed it. The lesson may have been edited since. */
export interface ShownStep {
  /** Counted from 0. */
  index: number;
  title: string;
  /** False for a step that is only where to go on next time. It never counts as reached. */
  isSeen: boolean;
}

/** Where to go on in a lesson as it is now. Steps are counted from 0. */
export interface Place {
  /** The step to open. A done lesson without a stop mark opens at the beginning. */
  step: number;
  /** The last step with something left to do. */
  lastStep: number;
  /** How many exercises and questions are left once every step was reached. 0 while there are steps to see. */
  exercisesLeft: number;
  questionsLeft: number;
  /** The step is the one of the stop mark. What is left can be before it. */
  isAtStop: boolean;
}

export interface SavedPlace {
  trail: readonly string[];
  endTrail: readonly string[] | null;
  doneAt: Date | null;
}

/** What a lesson's row has before the learner goes to a step. `furthestTrail` is null in one from before it was kept. */
export interface Trails {
  trail: string[];
  furthestTrail: string[] | null;
}

/** Of a lesson that has no saved place. */
export const nowhere: SavedPlace = { trail: [], endTrail: null, doneAt: null };

/** The titles up to and including this step. */
export function trailTo(lesson: Lesson, step: number): string[] {
  return lesson.steps.slice(0, step + 1).map(({ title }) => title);
}

/**
 * The one rule for where to go on: the step that was left, or, when every step was reached and only
 * exercises or questions are left, the step of the first one. The step of the stop mark goes before both.
 */
export function placeIn(lesson: Lesson, saved: SavedPlace, isLeft: (part: Part) => boolean, stopStep: number | undefined): Place {
  const lastStep = lesson.steps.length - 1;
  const isAtStop = stopStep !== undefined;
  if (saved.doneAt) return { step: stopStep ?? 0, lastStep, exercisesLeft: 0, questionsLeft: 0, isAtStop };
  const left = hasReachedEnd(lesson, saved)
    ? lesson.steps.flatMap(({ core }, step) => core.filter(isLeft).map(({ kind }) => ({ kind, step })))
    : [];
  const step = stopStep ?? left[0]?.step ?? stepOf(lesson, saved.trail);
  return {
    step,
    lastStep: Math.max(left.at(-1)?.step ?? lastStep, step),
    exercisesLeft: left.filter(({ kind }) => kind === "exercise").length,
    questionsLeft: left.filter(({ kind }) => kind === "question").length,
    isAtStop,
  };
}

/** False again when steps were added after the one that was the last. */
export function hasReachedEnd(lesson: Lesson, { endTrail }: Pick<SavedPlace, "endTrail">): boolean {
  return endTrail !== null && stepOf(lesson, endTrail) === lesson.steps.length - 1;
}

/**
 * What to save when the learner goes to a shown step. A step that is gone never counts as the end, and
 * its number only counts when it is not before the place already saved. The furthest step never goes back.
 */
export function goTo(
  lesson: Lesson,
  { index, title, isSeen }: ShownStep,
  saved: Trails,
): { trail: string[]; furthestTrail: string[]; endTrail?: string[] } {
  const place = placeAt(lesson, { index, title, isSeen }, saved.trail);
  const furthest = saved.furthestTrail ?? saved.trail;
  const isFurther = isSeen && stepOf(lesson, place.trail) >= stepOf(lesson, furthest);
  return { ...place, furthestTrail: isFurther ? place.trail : furthest };
}

function placeAt(lesson: Lesson, { index, title, isSeen }: ShownStep, savedTrail: string[]): { trail: string[]; endTrail?: string[] } {
  const last = lesson.steps.length - 1;
  const found = findStep(lesson, title);
  if (found === undefined) {
    const closest = Math.min(index, last);
    return { trail: stepOf(lesson, savedTrail) > closest ? savedTrail : trailTo(lesson, closest) };
  }
  const trail = trailTo(lesson, found);
  return isSeen && found === last ? { trail, endTrail: trail } : { trail };
}

/**
 * Finds a saved place in the lesson as it is now. Steps have no ids, so they are known by title. When
 * the step itself is gone or renamed, the place is right after the nearest earlier step that is still
 * there. When none is, the same number of steps in.
 */
export function stepOf(lesson: Lesson, trail: readonly string[]): number {
  const last = lesson.steps.length - 1;
  for (let index = trail.length - 1; index >= 0; index--) {
    const found = findStep(lesson, trail[index] ?? "");
    if (found !== undefined) return Math.min(index === trail.length - 1 ? found : found + 1, last);
  }
  return Math.min(Math.max(trail.length - 1, 0), last);
}

/** The lesson format allows a title only once. */
function findStep({ steps }: Lesson, title: string): number | undefined {
  const index = steps.findIndex((step) => step.title === title);
  return index < 0 ? undefined : index;
}

import type { Lesson } from "@/content";

/** The titles up to and including this step. */
export function trailTo(lesson: Lesson, step: number): string[] {
  return lesson.steps.slice(0, step + 1).map(({ title }) => title);
}

/**
 * Finds a saved place in the lesson as it is now. Steps have no ids, so they are known by title. When
 * the step itself is gone or renamed, the place is right after the nearest earlier step that is still
 * there. When none is, the same number of steps in. With two equal titles, the nearest one counts.
 */
export function stepOf(lesson: Lesson, { trail }: { trail: readonly string[] }): number {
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

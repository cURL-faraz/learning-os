/**
 * Where a part session ends, from the `until` in the lesson's address: a step counted from 1, as Today
 * shows it. Gives the step counted from 0, or null when the session is the rest of the lesson.
 */
export function readSessionEnd(
  until: string | string[] | undefined,
  { step, lastStep }: { step: number; lastStep: number },
): number | null {
  if (typeof until !== "string" || !/^\d{1,4}$/.test(until)) return null;
  const end = Number(until) - 1;
  // An old address: the learner is past it, or the lesson got shorter.
  return end >= step && end < lastStep ? end : null;
}

/** The `step` in the lesson's address, counted from 1: Review links to one. Gives it counted from 0, or null. */
export function readFirstStep(step: string | string[] | undefined, total: number): number | null {
  if (typeof step !== "string" || !/^\d{1,4}$/.test(step)) return null;
  const first = Number(step) - 1;
  return first >= 0 && first < total ? first : null;
}

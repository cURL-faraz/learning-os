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

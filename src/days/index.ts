// Days on the learner's calendar, written as `2026-03-01`. Pure, and used by the server and the browser.

/** What day it is for the learner, and where their days begin and end. */
export interface LearnerDay {
  today: string;
  /** Without one that is usable, days are those in UTC. */
  timeZone: string | undefined;
}

/** Gives the day of a moment there. Made once for many moments, as making a format is slow. */
export function dayIn(timeZone: string | undefined): (moment: Date) => string {
  // Swedish writes dates in this order.
  const formatIn = (zone: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  let format: Intl.DateTimeFormat;
  try {
    format = formatIn(timeZone ?? "UTC");
  } catch {
    format = formatIn("UTC");
  }
  return (moment) => format.format(moment);
}

// In UTC every day has the same length, so the change to summer time cannot make one too few or too many.
const DAY = 86_400_000;
const startOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const daysBetween = (from: string, to: string) => (startOf(to) - startOf(from)) / DAY;
export const addDays = (day: string, amount: number) => new Date(startOf(day) + amount * DAY).toISOString().slice(0, 10);

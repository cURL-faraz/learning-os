/** The date in this time zone, as `2026-03-01`. */
export function dayIn(timeZone: string, moment: Date): string {
  // Swedish writes dates in this order.
  return moment.toLocaleDateString("sv-SE", { timeZone });
}

/** Counts in dates, so a day with 23 or 25 hours is one day. */
export function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

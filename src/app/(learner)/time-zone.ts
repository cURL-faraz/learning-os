export const TIME_ZONE_COOKIE = "time-zone";

/**
 * The date where the learner is, as `2026-03-01`. The server and the browser both use it, so they agree
 * on when a day ends. Without a usable time zone the date is the one in UTC.
 */
export function localDay(moment: Date, timeZone = "UTC"): string {
  try {
    // Swedish writes dates in this order.
    return moment.toLocaleDateString("sv-SE", { timeZone });
  } catch {
    return moment.toISOString().slice(0, 10);
  }
}

/** In the learner's own time, or UTC and saying so. */
export function shownMoment(moment: Date, timeZone?: string): string {
  const options = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;
  try {
    if (timeZone) return moment.toLocaleString("en-GB", { ...options, timeZone });
  } catch {
    // Not a time zone this server knows.
  }
  return `${moment.toLocaleString("en-GB", { ...options, timeZone: "UTC" })} UTC`;
}

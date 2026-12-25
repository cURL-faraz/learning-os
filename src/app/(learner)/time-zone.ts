import { dayIn, daysBetween } from "@/days";

export const TIME_ZONE_COOKIE = "time-zone";

/** The date where the learner is. The server and the browser both use it, so they agree on when a day ends. */
export const localDay = (moment: Date, timeZone?: string): string => dayIn(timeZone)(moment);

/** When a later day is, to follow a verb: "tomorrow", "on Monday", "on 3 February". */
export function whenIs(day: string, today: string): string {
  const away = daysBetween(today, day);
  if (away === 1) return "tomorrow";
  const options: Intl.DateTimeFormatOptions = away < 7 ? { weekday: "long" } : { day: "numeric", month: "long", ...(away > 300 && { year: "numeric" }) };
  return `on ${new Date(day).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" })}`;
}

/** `1 March 2026`. */
export const shownDay = (day: string): string => new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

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

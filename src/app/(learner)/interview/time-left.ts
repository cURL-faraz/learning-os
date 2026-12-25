import { count } from "@/words";

/** What a screen reader hears: once at each of these, and nothing in between. */
export type Moment = "start" | "half" | "last-minute" | "up";

const MINUTE = 60_000;

/** The time left in calm words. It changes once a minute. */
export function describeLeft(left: number): string {
  if (left <= 0) return "Time is up";
  if (left <= MINUTE / 2) return "Less than a minute left";
  if (left <= MINUTE) return "About a minute left";
  return `${count(Math.ceil(left / MINUTE), "minute")} left`;
}

export function momentOf(left: number, minutes: number): Moment {
  if (left <= 0) return "up";
  if (left <= MINUTE) return "last-minute";
  return left <= (minutes * MINUTE) / 2 ? "half" : "start";
}

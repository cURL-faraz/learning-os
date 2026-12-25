import { cookies, headers } from "next/headers";
import type { LearnerDay } from "@/days";
import { localDay, TIME_ZONE_COOKIE } from "./time-zone";

/** The learner's time zone: what their browser said last, else where Vercel thinks they are. */
export async function getTimeZone(): Promise<string | undefined> {
  const saved = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  return saved ?? (await headers()).get("x-vercel-ip-timezone") ?? undefined;
}

/** What day it is for the learner, for what counts in days. */
export async function getLearnerDay(): Promise<LearnerDay> {
  return { today: await getToday(), timeZone: await getTimeZone() };
}

/** The learner's local day. */
export async function getToday(): Promise<string> {
  return localDay(new Date(), await getTimeZone());
}

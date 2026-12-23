import { cookies, headers } from "next/headers";
import { localDay } from "@/progress";
import { TIME_ZONE_COOKIE } from "./time-zone";

/** The learner's time zone: what their browser said last, else where Vercel thinks they are. */
export async function getTimeZone(): Promise<string | undefined> {
  const saved = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  return saved ?? (await headers()).get("x-vercel-ip-timezone") ?? undefined;
}

/** The learner's local day. */
export async function getToday(): Promise<string> {
  return localDay(new Date(), await getTimeZone());
}

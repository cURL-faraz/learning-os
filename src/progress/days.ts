import { and, eq, sql, sum } from "drizzle-orm";
import { getDb, studyTime } from "@/db";

/**
 * The date where the learner is, as `2026-03-01`. The browser knows the time zone and the app sends it
 * along; without a usable one the date is the one in UTC.
 */
export function localDay(moment: Date, timeZone = "UTC"): string {
  try {
    // Swedish writes dates in this order.
    return moment.toLocaleDateString("sv-SE", { timeZone });
  } catch {
    return moment.toISOString().slice(0, 10);
  }
}

/** Adds study time to a local day. Call it every so often while a lesson is open and in view. */
export async function recordStudyTime(learnerId: string, lessonId: string, day: string, seconds: number): Promise<void> {
  if (!(seconds >= 0)) throw new RangeError("Study time cannot be negative.");
  const db = await getDb();
  await db
    .insert(studyTime)
    .values({ learnerId, lessonId, day, seconds: Math.round(seconds) })
    .onConflictDoUpdate({
      target: [studyTime.learnerId, studyTime.day, studyTime.lessonId],
      set: { seconds: sql`${studyTime.seconds} + excluded.seconds` },
    });
}

/** Rounded to whole minutes, over all lessons of the day. */
export async function getStudyMinutes(learnerId: string, day: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ seconds: sum(studyTime.seconds).mapWith(Number) })
    .from(studyTime)
    .where(and(eq(studyTime.learnerId, learnerId), eq(studyTime.day, day)));
  return Math.round((row?.seconds ?? 0) / 60);
}

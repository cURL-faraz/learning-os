import "server-only";
import { asc, eq, ne, sql } from "drizzle-orm";
import { dayIn } from "@/days";
import { getDb, studyClock, studyTime } from "@/db";

export const studyKinds = studyTime.kind.enumValues;
export type StudyKind = (typeof studyKinds)[number];

/** The minutes of one kind on one of the learner's days. */
export type StudyDay = Pick<typeof studyTime.$inferSelect, "day" | "kind" | "minutes">;

const MINUTE = 60;
/** So many seconds a message may come late after the one before it, and still have a minute of its own. */
const LATE = 15;

/**
 * Counts one minute, if there was one. A page only says that a minute is full, and never how much. Each
 * minute takes the next stretch of time by the server's clock: after the one that counted before, and
 * not in the future. So there can never be more minutes than time that has passed, whatever arrives
 * twice, late, all at once or from many tabs. What cannot be counted is dropped.
 */
export async function countMinute(
  learnerId: string,
  { id: messageId, kind }: { /** Made anew by the page for each minute. */ id: string; kind: StudyKind },
  timeZone: string | undefined,
  now = new Date(),
): Promise<void> {
  const secondsAgo = (seconds: number) => new Date(now.getTime() - seconds * 1000);
  const end = sql`${studyClock.countedUntil} + interval '${sql.raw(String(MINUTE))} seconds'`;
  await (await getDb()).transaction(async (tx) => {
    // One statement, so that two at once wait for each other here.
    const [counted] = await tx
      .insert(studyClock)
      .values({ learnerId, messageId, countedUntil: secondsAgo(LATE) })
      .onConflictDoUpdate({
        target: studyClock.learnerId,
        set: { messageId, countedUntil: sql`greatest(${end}, excluded.counted_until)` },
        setWhere: sql`${end} <= ${now.toISOString()}::timestamptz and ${ne(studyClock.messageId, messageId)}`,
      })
      .returning({ learnerId: studyClock.learnerId });
    if (!counted) return;
    await tx
      .insert(studyTime)
      .values({ learnerId, day: dayIn(timeZone)(now), kind, minutes: 1 })
      .onConflictDoUpdate({ target: [studyTime.learnerId, studyTime.day, studyTime.kind], set: { minutes: sql`${studyTime.minutes} + 1` } });
  });
}

/** Every day that has minutes, the oldest first. */
export async function getStudyTime(learnerId: string): Promise<StudyDay[]> {
  const { day, kind, minutes } = studyTime;
  return (await getDb()).select({ day, kind, minutes }).from(studyTime).where(eq(studyTime.learnerId, learnerId)).orderBy(asc(day), asc(kind));
}

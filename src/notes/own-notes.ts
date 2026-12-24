import { and, eq, sql } from "drizzle-orm";
import { getDb, ownNotes } from "@/db";

/** The learner's own notes on a lesson. Version 0 is what was never saved. */
export interface OwnNotes {
  text: string;
  version: number;
}

const mine = (learnerId: string, lessonId: string) => and(eq(ownNotes.learnerId, learnerId), eq(ownNotes.lessonId, lessonId));

export async function getOwnNotes(learnerId: string, lessonId: string): Promise<OwnNotes> {
  const db = await getDb();
  const [row] = await db.select({ text: ownNotes.text, version: ownNotes.version }).from(ownNotes).where(mine(learnerId, lessonId));
  return row ?? { text: "", version: 0 };
}

/** By lesson id. */
export async function getAllOwnNotes(learnerId: string): Promise<ReadonlyMap<string, string>> {
  const db = await getDb();
  const rows = await db.select({ lessonId: ownNotes.lessonId, text: ownNotes.text }).from(ownNotes).where(eq(ownNotes.learnerId, learnerId));
  return new Map(rows.map(({ lessonId, text }) => [lessonId, text]));
}

/** Without control characters, which the database refuses, and with one kind of line end. */
const clean = (text: string) => text.toWellFormed().replace(/\r\n?/g, "\n").replace(/(?![\n\t])\p{Cc}/gu, "");

/**
 * Saves the text when `version` is still the latest one. Otherwise nothing changes, and it gives what is
 * saved now, so that the learner decides. Saving the same text twice is no conflict.
 */
export async function saveOwnNotes(learnerId: string, lessonId: string, notes: OwnNotes): Promise<{ isSaved: boolean; latest: OwnNotes }> {
  const text = clean(notes.text);
  const db = await getDb();
  const [saved] = notes.version === 0
    ? await db.insert(ownNotes).values({ learnerId, lessonId, text, version: 1 }).onConflictDoNothing().returning({ version: ownNotes.version })
    : await db
        .update(ownNotes)
        .set({ text, version: sql`${ownNotes.version} + 1`, savedAt: sql`now()` })
        .where(and(mine(learnerId, lessonId), eq(ownNotes.version, notes.version)))
        .returning({ version: ownNotes.version });
  if (saved) return { isSaved: true, latest: { text, version: saved.version } };
  const latest = await getOwnNotes(learnerId, lessonId);
  return { isSaved: latest.text === text, latest };
}

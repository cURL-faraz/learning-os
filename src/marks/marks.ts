import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Lesson } from "@/content";
import { getDb, mark } from "@/db";
import { readText, type Quote } from "@/text";
import { findQuote, type Place } from "./find";

export const meanings = ["key-idea", "example", "confusing"] as const;
export type Meaning = (typeof meanings)[number];

/** A mark as it is saved. The page makes the id, so that saving it twice, or putting it back, is safe. */
export type MarkInput = Quote & { id: string } & ({ kind: "highlight"; meaning: Meaning } | { kind: "stop" });

/** The place is null when the text has changed, so that the quote is not found. */
export type Mark = MarkInput & { place: Place | null };

/** The learner's marks on this lesson in the order of its text. Those that are not found come last. */
export async function getMarks(learnerId: string, lesson: Lesson): Promise<Mark[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(mark)
    .where(and(eq(mark.learnerId, learnerId), eq(mark.lessonId, lesson.id)))
    .orderBy(mark.createdAt);
  if (!rows.length) return [];
  const steps = textsOf(lesson);
  const marks = rows.map(({ id, kind, meaning, stepTitle, quote, before, after }): Mark => {
    const anchor = { id, stepTitle, quote, before, after, place: findQuote({ stepTitle, quote, before, after }, steps) };
    return kind === "stop" ? { ...anchor, kind } : { ...anchor, kind, meaning: meaning ?? "key-idea" };
  });
  // A stop mark stands after its paragraph.
  const order = ({ kind, place }: Mark): [number, number] => (place ? [place.step, kind === "stop" ? place.to : place.from] : [Infinity, 0]);
  return marks.sort((a, b) => {
    const [[stepA, fromA], [stepB, fromB]] = [order(a), order(b)];
    return stepA === stepB ? fromA - fromB : stepA - stepB;
  });
}

/** Saves and removes marks, all or none. A new stop mark takes the place of the lesson's old one. */
export async function saveMarks(learnerId: string, lessonId: string, change: { save: MarkInput[]; remove: string[] }): Promise<void> {
  const mine = and(eq(mark.learnerId, learnerId), eq(mark.lessonId, lessonId));
  const db = await getDb();
  await db.transaction(async (tx) => {
    if (change.remove.length) await tx.delete(mark).where(and(mine, inArray(mark.id, change.remove)));
    for (const { id, kind, stepTitle, quote, before, after, ...rest } of change.save) {
      if (kind === "stop") await tx.delete(mark).where(and(mine, eq(mark.kind, "stop"), notInArray(mark.id, [id])));
      const values = { kind, meaning: "meaning" in rest ? rest.meaning : null, stepTitle, quote, before, after };
      await tx
        .insert(mark)
        .values({ id, learnerId, lessonId, ...values })
        .onConflictDoUpdate({ target: mark.id, set: values, setWhere: sql`${mark.learnerId} = ${learnerId} and ${mark.lessonId} = ${lessonId}` });
    }
  });
}

/** Removes the stop mark once the learner is at a step after its own. */
export async function passStopMark(learnerId: string, lesson: Lesson, shown: { index: number; title: string }): Promise<void> {
  const stop = (await getMarks(learnerId, lesson)).find(({ kind }) => kind === "stop");
  if (!stop) return;
  const stepOf = (title: string) => lesson.steps.findIndex((step) => step.title === title);
  const stopStep = stop.place?.step ?? stepOf(stop.stepTitle);
  const shownStep = stepOf(shown.title);
  if (stopStep < 0 || (shownStep < 0 ? shown.index : shownStep) <= stopStep) return;
  await saveMarks(learnerId, lesson.id, { save: [], remove: [stop.id] });
}

const textsOf = ({ steps }: Lesson) => steps.map((step) => ({ title: step.title, text: readText(step).text }));

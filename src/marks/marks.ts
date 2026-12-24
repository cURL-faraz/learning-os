import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Lesson } from "@/content";
import { getDb, mark, type Db } from "@/db";
import { readText, type Quote } from "@/text";
import { quoteFinder, type Place } from "./find";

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
    .orderBy(mark.createdAt, mark.id);
  return rows.length ? readRows(rows, lesson) : [];
}

/** All the learner's marks by lesson id, also those of lessons that `readLessons` does not give. These have no place. */
export async function getAllMarks(learnerId: string, readLessons: (ids: string[]) => Promise<ReadonlyMap<string, Lesson>>): Promise<ReadonlyMap<string, Mark[]>> {
  const db = await getDb();
  const rows = await db.select().from(mark).where(eq(mark.learnerId, learnerId)).orderBy(mark.createdAt, mark.id);
  const byLesson = Map.groupBy(rows, ({ lessonId }) => lessonId);
  const lessons = await readLessons([...byLesson.keys()]);
  return new Map([...byLesson].map(([id, own]) => [id, readRows(own, lessons.get(id) ?? { steps: [] })]));
}

function readRows(rows: (typeof mark.$inferSelect)[], lesson: Pick<Lesson, "steps">): Mark[] {
  const find = finderFor(lesson);
  const marks = rows.map(({ id, kind, meaning, stepTitle, quote, before, after }): Mark => {
    const anchor = { id, stepTitle, quote, before, after, place: find({ stepTitle, quote, before, after }) };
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

/** The step of each lesson's stop mark and when it was put there, by lesson id. A lesson without one, or with one that is not found, is not here. */
export async function getStops(
  db: Pick<Db, "select">,
  learnerId: string,
  lessons: Iterable<Lesson>,
): Promise<ReadonlyMap<string, { step: number; markedAt: Date }>> {
  const byId = new Map([...lessons].map((lesson) => [lesson.id, lesson]));
  const found = new Map<string, { step: number; markedAt: Date }>();
  if (!byId.size) return found;
  const stops = await db
    .select()
    .from(mark)
    .where(and(eq(mark.learnerId, learnerId), eq(mark.kind, "stop"), inArray(mark.lessonId, [...byId.keys()])));
  for (const stop of stops) {
    const lesson = byId.get(stop.lessonId);
    const place = lesson && finderFor(lesson)(stop);
    if (place) found.set(stop.lessonId, { step: place.step, markedAt: stop.createdAt });
  }
  return found;
}

/** Removes the stop mark once the learner is at a step after its own. */
export async function passStopMark(learnerId: string, lesson: Lesson, shown: { index: number; title: string }): Promise<void> {
  const db = await getDb();
  const [stop] = await db.select().from(mark).where(and(eq(mark.learnerId, learnerId), eq(mark.lessonId, lesson.id), eq(mark.kind, "stop")));
  if (!stop) return;
  const stepOf = (title: string) => lesson.steps.findIndex((step) => step.title === title);
  const stopStep = finderFor(lesson)(stop)?.step ?? stepOf(stop.stepTitle);
  const shownStep = stepOf(shown.title);
  if (stopStep < 0 || (shownStep < 0 ? shown.index : shownStep) <= stopStep) return;
  await saveMarks(learnerId, lesson.id, { save: [], remove: [stop.id] });
}

/** Finds quotes in the text of a lesson, as a learner sees it. */
export const finderFor = ({ steps }: Pick<Lesson, "steps">) => quoteFinder(steps.map((step) => ({ title: step.title, text: readText(step).text })));

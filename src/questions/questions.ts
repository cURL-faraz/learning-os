import { randomInt } from "node:crypto";
import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Lesson } from "@/content";
import { getDb, parkedQuestion } from "@/db";
import { finderFor } from "@/marks";
import type { Quote } from "@/text";
import { showAnswer, type Answer } from "./answers";

/** A question as the page parks it. The page makes the id, so that parking it twice is safe. The quote is empty when it is about the whole step. */
export type QuestionInput = Quote & { id: string; question: string };

export interface ParkedQuestion extends QuestionInput {
  ref: string;
  lessonId: string;
  /** Counted from 0, or null when the text it is about has changed. */
  step: number | null;
  /** The characters of the step's text, or null for the whole step. */
  range: { from: number; to: number } | null;
  ownAnswer: string | null;
  answer: Answer | null;
}

type Row = typeof parkedQuestion.$inferSelect;
type Find = (row: Row) => Pick<ParkedQuestion, "step" | "range">;

/** Gives those that can be read, by id. */
type ReadLessons = (ids: string[]) => Promise<ReadonlyMap<string, Lesson>>;

const nowhere = { step: null, range: null };

function findIn(lesson: Lesson): Find {
  const find = finderFor(lesson);
  return (row) => {
    if (!row.quote) {
      const step = lesson.steps.findIndex(({ title }) => title === row.stepTitle);
      return step < 0 ? nowhere : { step, range: null };
    }
    const place = find(row);
    return place ? { step: place.step, range: { from: place.from, to: place.to } } : nowhere;
  };
}

function read(row: Row, find: Find): ParkedQuestion {
  const { id, ref, lessonId, stepTitle, quote, before, after, question, ownAnswer, answer, sources } = row;
  const shown = answer === null ? null : showAnswer(answer, sources ?? []);
  return { id, ref, lessonId, stepTitle, quote, before, after, question, ownAnswer, answer: shown, ...find(row) };
}

/** The questions parked in this lesson, oldest first. */
export async function getQuestions(learnerId: string, lesson: Lesson): Promise<ParkedQuestion[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(parkedQuestion)
    .where(and(eq(parkedQuestion.learnerId, learnerId), eq(parkedQuestion.lessonId, lesson.id)))
    .orderBy(parkedQuestion.createdAt, parkedQuestion.id);
  if (!rows.length) return [];
  const find = findIn(lesson);
  return rows.map((row) => read(row, find));
}

/** Every parked question, oldest first, also those of lessons that cannot be read. */
export async function getAllQuestions(learnerId: string, readLessons: ReadLessons): Promise<ParkedQuestion[]> {
  const db = await getDb();
  const rows = await db.select().from(parkedQuestion).where(eq(parkedQuestion.learnerId, learnerId)).orderBy(parkedQuestion.createdAt, parkedQuestion.id);
  return readAll(rows, readLessons);
}

/** How many are open and how many have an answer. */
export async function countQuestions(learnerId: string): Promise<{ open: number; answered: number }> {
  const db = await getDb();
  const [counted] = await db.select({ all: count(), open: sql<number>`count(*) filter (where ${isOpen})`.mapWith(Number) }).from(parkedQuestion).where(eq(parkedQuestion.learnerId, learnerId));
  const { all, open } = counted ?? { all: 0, open: 0 };
  return { open, answered: all - open };
}

/** One of the learner's questions, or null when it is gone. */
export async function getQuestion(learnerId: string, id: string, readLessons: ReadLessons): Promise<ParkedQuestion | null> {
  const db = await getDb();
  const rows = await db.select().from(parkedQuestion).where(mine(learnerId, id));
  return (await readAll(rows, readLessons))[0] ?? null;
}

async function readAll(rows: Row[], readLessons: ReadLessons): Promise<ParkedQuestion[]> {
  const lessons = await readLessons([...new Set(rows.map(({ lessonId }) => lessonId))]);
  const finders = new Map([...lessons].map(([id, lesson]) => [id, findIn(lesson)]));
  return rows.map((row) => read(row, finders.get(row.lessonId) ?? (() => nowhere)));
}

/** Without signs that look like another one. */
const refSigns = "abcdefghjkmnpqrstuvwxyz23456789";
/** Starts with a letter that makes no number and no `true` of it, for it is written in YAML without quotes. */
const newRef = () => `q${Array.from({ length: 5 }, () => refSigns[randomInt(refSigns.length)]).join("")}`;

/** As it is saved: without control characters, which the database refuses, and with one kind of line end. */
const clean = (text: string) => text.toWellFormed().replace(/\r\n?/g, "\n").replace(/(?![\n\t])\p{Cc}/gu, "").trim();

/**
 * Parks a question and gives its ref. Parking the same one again gives the same ref. `sent` is what was sent
 * under this id before, when the reply got lost: the new words may then take the place of those. Gives null
 * when other words are there, or when it is answered: then nothing is written, and it needs an id of its own.
 */
export async function parkQuestion(learnerId: string, lessonId: string, input: QuestionInput, sent?: string | null): Promise<string | null> {
  const { id, stepTitle, quote, before, after } = input;
  const question = clean(input.question);
  if (!question) throw new Error("A question needs words.");
  const db = await getDb();
  for (let tries = 0; tries < 5; tries++) {
    const [known] = await db.select().from(parkedQuestion).where(mine(learnerId, id));
    if (known?.question === question) return known.ref;
    if (known) {
      if (typeof sent !== "string") return null;
      const [changed] = await db
        .update(parkedQuestion)
        .set({ question })
        .where(and(mineAndOpen(learnerId, id), eq(parkedQuestion.question, clean(sent))))
        .returning({ ref: parkedQuestion.ref });
      return changed?.ref ?? null;
    }
    const [parked] = await db
      .insert(parkedQuestion)
      .values({ id, learnerId, lessonId, ref: newRef(), stepTitle, quote, before, after, question })
      .onConflictDoNothing()
      .returning({ ref: parkedQuestion.ref });
    if (parked) return parked.ref;
    // The ref is taken, or the same question came twice at once.
  }
  throw new Error("The question could not be parked.");
}

const isOpen = and(isNull(parkedQuestion.answer), isNull(parkedQuestion.ownAnswer));
const mine = (learnerId: string, id: string) => and(eq(parkedQuestion.id, id), eq(parkedQuestion.learnerId, learnerId));
const mineAndOpen = (learnerId: string, id: string) => and(mine(learnerId, id), isOpen);

/**
 * Changes the words of an open question. `seen` is how it read when the learner began to change it. Gives
 * false when it reads otherwise by now, is not open any more, or is gone: then nothing is written.
 */
export async function rewordQuestion(learnerId: string, id: string, words: string, seen: string): Promise<boolean> {
  const question = clean(words);
  if (!question) throw new Error("A question needs words.");
  const db = await getDb();
  return (await db.update(parkedQuestion).set({ question }).where(and(mineAndOpen(learnerId, id), inArray(parkedQuestion.question, [clean(seen), question]))).returning({ id: parkedQuestion.id })).length > 0;
}

/** Removes an open question. Gives false when it is answered: then it stays. */
export async function removeQuestion(learnerId: string, id: string): Promise<boolean> {
  const db = await getDb();
  await db.delete(parkedQuestion).where(mineAndOpen(learnerId, id));
  return (await db.select({ id: parkedQuestion.id }).from(parkedQuestion).where(mine(learnerId, id))).length === 0;
}

/**
 * Saves the learner's own answer, or a better one. It stands beside an answer from the provider. `seen` is
 * their answer when they began to write, or null. Gives false when there is another one by now, or the
 * question is gone: then nothing is written.
 */
export async function answerInOwnWords(learnerId: string, id: string, words: string, seen: string | null): Promise<boolean> {
  const ownAnswer = clean(words);
  if (!ownAnswer) throw new Error("An answer needs words.");
  const db = await getDb();
  // The same words again are a second try whose first answer got lost on the way.
  const isAsSeen = or(eq(parkedQuestion.ownAnswer, ownAnswer), seen === null ? isNull(parkedQuestion.ownAnswer) : eq(parkedQuestion.ownAnswer, clean(seen)));
  return (await db.update(parkedQuestion).set({ ownAnswer }).where(and(mine(learnerId, id), isAsSeen)).returning({ id: parkedQuestion.id })).length > 0;
}

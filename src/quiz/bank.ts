import { and, desc, eq, isNotNull, isNull, lte, or } from "drizzle-orm";
import type { Lesson } from "@/content";
import { dayIn as dayOf, type LearnerDay } from "@/days";
import { getDb, quiz } from "@/db";
import { getEnv } from "@/env";
import { getAnswersTo, getProgress, getQuizAnswers, getSchedules } from "@/progress";
import { readCopies } from "./copies";
import { dayIn } from "./day";
import type { AskedQuestion } from "./file";
import { getWaitingQuestions } from "./interview";
import { findTodaysRow, questionsOf } from "./quizzes";

// The bank: every question of a lesson that is done, and of every quiz that was opened or is no longer
// offered. It is worked out when it is asked for, and stored nowhere. Only what is made from it is.

/** Gives those that are in the vault and can be opened, by id. */
export type ReadLessons = (ids: string[]) => Promise<ReadonlyMap<string, Lesson>>;

export interface Bank {
  /** Those that can be asked now, the best first: due, then from weak topics, then not asked for longest. */
  questions: AskedQuestion[];
  /** How many of them, from the first on, are due. */
  due: number;
  /** There are more, but they were answered today or wait in a quiz or an interview that is not finished. */
  isLeftOut: boolean;
  /** The first day on which one of them all is due, which can have come. */
  nextDue: string | null;
}

/** With fewer there is no quiz and no interview. */
export const FEWEST = 3;
const [USUAL, MOST] = [5, 8];

export async function readBank(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now: Date): Promise<Bank> {
  const all = await readAll(learnerId, readLessons, now);
  const waiting = await readWaiting(learnerId, day, now);
  const schedules = await getSchedules(learnerId, day);
  const progress = await getAnswersTo(learnerId, all.map(({ question }) => question));
  /** The same rule as for `weak` in `due.json`: a topic with a question whose latest answer was not Got it. */
  const weak = new Set(all.flatMap(({ question }) => (progress.get(question.id)?.isToReview ? question.nodes : [])));
  const known = all.map((asked) => {
    const { isDue = false, recall = 0, lastDay = "", dueDay = null } = schedules.get(asked.question.id) ?? {};
    const isWeak = (progress.get(asked.question.id)?.isToReview ?? false) || asked.question.nodes.some((node) => weak.has(node));
    return { asked, isDue, recall, lastDay, dueDay, rank: isDue ? 0 : isWeak ? 1 : 2 };
  });
  const free = known.filter(({ asked, lastDay }) => lastDay !== day.today && !waiting.has(asked.question.id));
  free.sort((a, b) => a.rank - b.rank || (a.isDue ? a.recall - b.recall : compare(a.lastDay, b.lastDay)) || compare(a.asked.question.id, b.asked.question.id));
  return {
    questions: free.map(({ asked }) => asked),
    due: free.filter(({ isDue }) => isDue).length,
    isLeftOut: waiting.size > 0 || free.length < known.length,
    nextDue: known.flatMap(({ dueDay }) => dueDay ?? []).sort()[0] ?? null,
  };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Each question once: from its lesson, or from the newest quiz that has it. */
async function readAll(learnerId: string, readLessons: ReadLessons, now: Date): Promise<AskedQuestion[]> {
  const done = [...(await getProgress(learnerId, []))].flatMap(([id, { status }]) => (status === "done" ? id : []));
  const hasCome = lte(quiz.day, dayIn(getEnv().QUIZ_TIME_ZONE, now));
  const rows = await (await getDb())
    .select()
    .from(quiz)
    .where(and(eq(quiz.learnerId, learnerId), eq(quiz.origin, "exchange"), or(isNotNull(quiz.openedAt), hasCome)))
    .orderBy(desc(quiz.day));
  const fromQuizzes = [...rows.flatMap(questionsOf), ...(await readCopies(learnerId))];
  const lessons = await readLessons([...new Set([...done, ...fromQuizzes.map(({ lessonId }) => lessonId)])]);
  const fromLessons = done.flatMap((lessonId) =>
    (lessons.get(lessonId)?.steps ?? []).flatMap(({ core }) => core.flatMap((part) => (part.kind === "question" ? { lessonId, question: part.question, source: "lesson" as const } : []))));
  const byId = new Map<string, AskedQuestion>();
  for (const one of [...fromLessons, ...fromQuizzes]) {
    if (lessons.has(one.lessonId) && !byId.has(one.question.id)) byId.set(one.question.id, { ...one, source: one.source ?? "quiz" });
  }
  return [...byId.values()];
}

/** What the learner is still asked elsewhere. Asking it here, too, would spoil it there. */
async function readWaiting(learnerId: string, { today }: LearnerDay, now: Date): Promise<ReadonlySet<string>> {
  const db = await getDb();
  const waiting = await getWaitingQuestions(learnerId, now);
  const offered = await findTodaysRow(db, learnerId, today, now);
  // One from the bank waits behind a newer one from the exchange.
  const made = await db.select().from(quiz).where(and(eq(quiz.learnerId, learnerId), eq(quiz.origin, "bank"), eq(quiz.day, today), isNull(quiz.finishedAt)));
  const rows = [...(offered ? [offered] : []), ...made];
  const answers = await getQuizAnswers(db, learnerId, rows.map(({ id }) => id));
  const left = rows.flatMap((row) => questionsOf(row).flatMap(({ question }) => (answers.get(row.id)?.has(question.id) ? [] : question.id)));
  return new Set([...waiting, ...left]);
}

export type BankOffer =
  | { kind: "ready"; /** How many it would have. */ questions: number }
  /** One was finished today, and a day has at most one. */
  | { kind: "had-one" }
  | ({ kind: "too-few"; /** How many could be asked now. */ ready: number } & Pick<Bank, "isLeftOut" | "nextDue">);

const sizeOf = ({ questions, due }: Bank) => Math.min(questions.length, MOST, Math.max(USUAL, due));

async function hasHadOne(learnerId: string, { today, timeZone }: LearnerDay): Promise<boolean> {
  const [latest] = await (await getDb()).select({ finishedAt: quiz.finishedAt }).from(quiz).where(and(eq(quiz.learnerId, learnerId), isNotNull(quiz.finishedAt))).orderBy(desc(quiz.finishedAt)).limit(1);
  return latest?.finishedAt ? dayOf(timeZone)(latest.finishedAt) === today : false;
}

/** Whether the app can make a quiz now. It makes none. */
export async function getBankOffer(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now = new Date()): Promise<BankOffer> {
  if (await hasHadOne(learnerId, day)) return { kind: "had-one" };
  const bank = await readBank(learnerId, readLessons, day, now);
  if (bank.questions.length >= FEWEST) return { kind: "ready", questions: sizeOf(bank) };
  return { kind: "too-few", ready: bank.questions.length, isLeftOut: bank.isLeftOut, nextDue: bank.nextDue };
}

/**
 * Makes today's quiz from the bank and gives its id, or that of the quiz that waits already. It is opened and
 * stays as it is from the start (ADR 13). Null when a quiz was finished today, or when there are too few questions.
 */
export async function makeQuiz(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now = new Date()): Promise<string | null> {
  const db = await getDb();
  const waiting = await findTodaysRow(db, learnerId, day.today, now);
  if (waiting) return waiting.id;
  if (await hasHadOne(learnerId, day)) return null;
  const bank = await readBank(learnerId, readLessons, day, now);
  if (bank.questions.length >= FEWEST) {
    const questions = bank.questions.slice(0, sizeOf(bank));
    // Another tab may have made it a moment ago. Then that one counts.
    await db.insert(quiz).values({ learnerId, origin: "bank", day: day.today, title: "Questions from before", questions, openedAt: now }).onConflictDoNothing();
  }
  const [made] = await db.select({ id: quiz.id }).from(quiz).where(and(eq(quiz.learnerId, learnerId), eq(quiz.origin, "bank"), eq(quiz.day, day.today)));
  return made?.id ?? null;
}

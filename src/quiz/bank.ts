import { and, eq } from "drizzle-orm";
import type { Lesson } from "@/content";
import { addDays, dayIn as dayOf, type LearnerDay } from "@/days";
import { getDb, quiz } from "@/db";
import { getEnv } from "@/env";
import { answersIn, progressOf } from "@/progress";
import { schedulesOf } from "@/schedule";
import { copiesOn } from "./copies";
import { dayIn } from "./day";
import type { AskedQuestion } from "./file";
import { waitingInInterviews } from "./interview";
import { findMadeRow, findTodaysRow, questionsOf } from "./quizzes";
import { getShelf, type Shelf } from "./shelf";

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
  /**
   * When there are enough again, once there are too few: as things are, tomorrow, or the day after what waits in a quiz or an
   * interview is finished. Null when all of them together are too few.
   */
  next: "tomorrow" | "after-waiting" | null;
}

/** With fewer there is no quiz and no interview. */
export const FEWEST = 3;
const [USUAL, MOST] = [5, 8];

export async function readBank(shelf: Shelf, readLessons: ReadLessons, day: LearnerDay, now: Date): Promise<Bank> {
  const all = await readAll(shelf, readLessons, now);
  const waiting = waitingOn(shelf, day.today, now);
  const schedules = schedulesOf(shelf.answers, day);
  const progress = progressOf(all.map(({ question }) => question), shelf.answers);
  /** The same rule as for `weak` in `due.json`: a topic with a question whose latest answer was not Got it. */
  const weak = new Set(all.flatMap(({ question }) => (progress.get(question.id)?.isToReview ? question.nodes : [])));
  const known = all.map((asked) => {
    const { isDue = false, recall = 0, lastDay = "", isSeenToday = false } = schedules.get(asked.question.id) ?? {};
    const isWeak = (progress.get(asked.question.id)?.isToReview ?? false) || asked.question.nodes.some((node) => weak.has(node));
    return { asked, isDue, recall, lastDay, isSeenToday, rank: isDue ? 0 : isWeak ? 1 : 2 };
  });
  const free = known.filter(({ asked, isSeenToday }) => !isSeenToday && !waiting.has(asked.question.id));
  free.sort((a, b) => a.rank - b.rank || (a.isDue ? a.recall - b.recall : compare(a.lastDay, b.lastDay)) || compare(a.asked.question.id, b.asked.question.id));
  // What was answered or compared today is free then, and what waits only if it does not wait any more.
  const waitingTomorrow = waitingOn(shelf, addDays(day.today, 1), new Date(now.getTime() + 24 * 60 * 60_000));
  const freeTomorrow = known.filter(({ asked }) => !waitingTomorrow.has(asked.question.id));
  return {
    questions: free.map(({ asked }) => asked),
    due: free.filter(({ isDue }) => isDue).length,
    isLeftOut: waiting.size > 0 || free.length < known.length,
    next: freeTomorrow.length >= FEWEST ? "tomorrow" : known.length >= FEWEST ? "after-waiting" : null,
  };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Each question once: from its lesson, or from the newest quiz that has it. */
async function readAll(shelf: Shelf, readLessons: ReadLessons, now: Date): Promise<AskedQuestion[]> {
  const done = shelf.lessons.flatMap(({ lessonId, doneAt }) => (doneAt ? lessonId : []));
  const today = dayIn(getEnv().QUIZ_TIME_ZONE, now);
  const rows = shelf.quizzes.filter(({ origin, openedAt, day }) => origin === "exchange" && (openedAt ?? day <= today));
  const fromQuizzes = [...rows.flatMap(questionsOf), ...copiesOn(shelf)];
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
function waitingOn(shelf: Shelf, today: string, now: Date): ReadonlySet<string> {
  // One from the bank waits behind a newer one from the exchange.
  const rows = [findTodaysRow(shelf, today, now), findMadeRow(shelf, today)].flatMap((row) => row ?? []);
  const left = rows.flatMap((row) => {
    const answers = answersIn(shelf.answers, "quizId", row.id);
    return questionsOf(row).flatMap(({ question }) => (answers.has(question.id) ? [] : question.id));
  });
  return new Set([...waitingInInterviews(shelf, now), ...left]);
}

export type BankOffer =
  | { kind: "ready"; /** How many it would have. */ questions: number }
  /** One was finished today, and a day has at most one. */
  | { kind: "had-one" }
  | ({ kind: "too-few"; /** How many could be asked now. */ ready: number } & Pick<Bank, "isLeftOut" | "next">);

const sizeOf = ({ questions, due }: Bank) => Math.min(questions.length, MOST, Math.max(USUAL, due));

const hasHadOne = ({ quizzes }: Shelf, { today, timeZone }: LearnerDay) => quizzes.some(({ finishedAt }) => finishedAt && dayOf(timeZone)(finishedAt) === today);

/** Whether the app can make a quiz now. It makes none. */
export async function getBankOffer(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now = new Date(), given?: Shelf): Promise<BankOffer> {
  const shelf = given ?? (await getShelf(learnerId));
  if (hasHadOne(shelf, day)) return { kind: "had-one" };
  const bank = await readBank(shelf, readLessons, day, now);
  if (bank.questions.length >= FEWEST) return { kind: "ready", questions: sizeOf(bank) };
  return { kind: "too-few", ready: bank.questions.length, isLeftOut: bank.isLeftOut, next: bank.next };
}

/**
 * Makes today's quiz from the bank and gives its id, or that of the quiz that waits already. It is opened and
 * stays as it is from the start (ADR 13). Null when a quiz was finished today, or when there are too few questions.
 */
export async function makeQuiz(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now = new Date()): Promise<string | null> {
  const db = await getDb();
  const shelf = await getShelf(learnerId);
  const waiting = findTodaysRow(shelf, day.today, now);
  if (waiting) return waiting.id;
  if (hasHadOne(shelf, day)) return null;
  const bank = await readBank(shelf, readLessons, day, now);
  if (bank.questions.length >= FEWEST) {
    const questions = bank.questions.slice(0, sizeOf(bank));
    // Another tab may have made it a moment ago. Then that one counts.
    await db.insert(quiz).values({ learnerId, origin: "bank", day: day.today, title: "Questions from before", questions, openedAt: now }).onConflictDoNothing();
  }
  const [made] = await db.select({ id: quiz.id }).from(quiz).where(and(eq(quiz.learnerId, learnerId), eq(quiz.origin, "bank"), eq(quiz.day, day.today)));
  return made?.id ?? null;
}

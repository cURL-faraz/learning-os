import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Question } from "@/content";
import { getDb, quiz, type Db } from "@/db";
import { getEnv } from "@/env";
import { getQuizAnswers, type Answer, type SavedAnswer } from "@/progress";
import { dayIn, daysBefore } from "./day";
import { quizQuestionSchema, readQuizFile } from "./file";

/** A quiz that is older than this and was never opened is not offered any more. */
const MOST_DAYS_OLD = 3;

export interface QuizQuestion {
  lessonId: string;
  question: Question;
  /** As it was given in this quiz. */
  answer: Answer | null;
}

export interface Quiz {
  id: string;
  /** The app made it from the bank. */
  isFromBank: boolean;
  /** Where its author is. For one from the bank: where the learner is. */
  day: string;
  title: string;
  revision: number;
  isOpened: boolean;
  questions: QuizQuestion[];
}

export type QuizTaken = { ok: true } | { ok: false; reason: string; /** It can be right later, without a change to the file. */ isForNow?: true };

/**
 * Takes in the quiz for this day from outside. All of it is data: it is checked, saved as text and shown as
 * text. A corrected one takes the place of the first, unless that was opened (ADR 13).
 */
export async function takeQuiz(learnerId: string, day: string, content: unknown, hasLesson: (id: string) => boolean): Promise<QuizTaken> {
  const file = readQuizFile(day, content);
  if (!file.ok) return file;
  const { title, questions } = file.quiz;
  const lost = questions.findIndex(({ lessonId }) => !hasLesson(lessonId));
  if (lost >= 0) return { ok: false, reason: `Question ${lost + 1} is about a lesson that the vault does not have`, isForNow: true };
  const db = await getDb();
  await db
    .insert(quiz)
    .values({ learnerId, origin: "exchange", day, title, questions })
    .onConflictDoUpdate({
      target: [quiz.learnerId, quiz.day],
      targetWhere: sql`${quiz.origin} = 'exchange'`,
      set: { title, questions, revision: sql`${quiz.revision} + 1` },
      setWhere: sql`${quiz.openedAt} is null and (${quiz.title}, ${quiz.questions}) is distinct from (excluded.title, excluded.questions)`,
    });
  return { ok: true };
}

/** Takes back what was never opened and has no file any more (ADR 13). `days` are all that have one. */
export async function withdrawQuizzes(learnerId: string, days: string[]): Promise<void> {
  const db = await getDb();
  await db.delete(quiz).where(and(eq(quiz.learnerId, learnerId), eq(quiz.origin, "exchange"), isNull(quiz.openedAt), notInArray(quiz.day, days)));
}

export type Row = typeof quiz.$inferSelect;
export type Reader = Pick<Db, "select">;

export const parseQuestions = (questions: unknown) => z.array(quizQuestionSchema).parse(questions);
export const questionsOf = ({ questions }: Row) => parseQuestions(questions);

export function quizOf(row: Row, answers: ReadonlyMap<string, Answer> | undefined): Quiz {
  const { id, day, title, revision, openedAt, origin } = row;
  return { id, isFromBank: origin === "bank", day, title, revision, isOpened: openedAt !== null, questions: questionsOf(row).map((asked) => ({ ...asked, answer: answers?.get(asked.question.id) ?? null })) };
}
export const readQuiz = async (db: Reader, row: Row): Promise<Quiz> => quizOf(row, (await getQuizAnswers(db, row.learnerId, [row.id])).get(row.id));

/** Every quiz that is saved, the latest day first. */
export const readQuizRows = (db: Reader, learnerId: string): Promise<Row[]> => db.select().from(quiz).where(eq(quiz.learnerId, learnerId)).orderBy(desc(quiz.day), desc(quiz.createdAt));

/** What it takes to say which quiz is offered. */
export interface Offered {
  quizzes: readonly Row[];
  answers: readonly SavedAnswer[];
}

const isBegun = ({ answers }: Offered, id: string) => answers.some(({ quizId }) => quizId === id);

/**
 * What to offer from the exchange: the newest whose day has come where its author is, if it is not too old and not
 * finished. Without one, the last that was left with an answer in it, however old it is.
 */
export function findArrivedRow(offered: Offered, now: Date): Row | null {
  const today = dayIn(getEnv().QUIZ_TIME_ZONE, now);
  const newest = offered.quizzes.find(({ origin, day }) => origin === "exchange" && day >= daysBefore(today, MOST_DAYS_OLD) && day <= today);
  if (newest && !newest.finishedAt) return newest;
  return offered.quizzes.find(({ id, openedAt, finishedAt }) => openedAt && !finishedAt && isBegun(offered, id)) ?? null;
}

/** The one that the app made on this day, until it is finished. */
export const findMadeRow = ({ quizzes }: Offered, today: string): Row | undefined => quizzes.find(({ origin, day, finishedAt }) => origin === "bank" && day === today && !finishedAt);

/**
 * The one quiz to offer. One from the bank that was begun today is finished first; without an answer in it,
 * one that arrived meanwhile goes before it. `today` is the learner's own day.
 */
export function findTodaysRow(offered: Offered, today: string, now: Date): Row | null {
  const made = findMadeRow(offered, today);
  return made && isBegun(offered, made.id) ? made : (findArrivedRow(offered, now) ?? made ?? null);
}

/** Whether it is the day of this quiz, where its author is. `today` is the learner's own day. */
export const isOfToday = ({ day, isFromBank }: Pick<Quiz, "day" | "isFromBank">, today: string, now = new Date()) => day === (isFromBank ? today : dayIn(getEnv().QUIZ_TIME_ZONE, now));

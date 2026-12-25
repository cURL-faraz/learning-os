import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { Question } from "@/content";
import { getDb, quiz } from "@/db";
import { getQuizAnswers, LessonChangedError, progressOf, readSavedAnswers, recordQuestionAnswer, type Answer, type QuestionProgress } from "@/progress";
import type { AskedQuestion } from "./file";
import { copiesOn } from "./copies";
import { findArrivedRow, questionsOf, readQuiz, readQuizRows, type Quiz, type Reader, type Row } from "./quizzes";
import { getShelf, type Shelf } from "./shelf";

// The page names the revision it shows. Null means that there is something else by now, or nothing: then
// nothing is written, and the page has to be opened again.

const mine = (learnerId: string, id: string) => and(eq(quiz.learnerId, learnerId), eq(quiz.id, id));

/** One that was opened, or that is offered now. */
async function findRow(db: Reader, learnerId: string, id: string, now: Date): Promise<Row | null> {
  const [row] = await db.select().from(quiz).where(mine(learnerId, id));
  if (!row || row.openedAt) return row ?? null;
  const offered = { quizzes: await readQuizRows(db, learnerId), answers: await readSavedAnswers(db, learnerId) };
  return findArrivedRow(offered, now)?.id === id ? row : null;
}

export async function getQuiz(learnerId: string, id: string, now = new Date()): Promise<Quiz | null> {
  const db = await getDb();
  const row = await findRow(db, learnerId, id, now);
  return row && readQuiz(db, row);
}

/** From here on a change to its file does not change it (ADR 13). */
export async function openQuiz(learnerId: string, id: string, now = new Date()): Promise<Quiz | null> {
  return change(learnerId, id, now, () => Promise.resolve());
}

export interface QuizAnswer {
  revision: number;
  questionId: string;
  response: string[];
  /** Only for a short answer. */
  selfRating?: Answer["result"] | undefined;
}

/** Gives the quiz with what was saved. That is an earlier answer when this question had one: the first one counts. */
export async function answerQuiz(learnerId: string, id: string, { revision, questionId, response, selfRating }: QuizAnswer, now = new Date()): Promise<Quiz | null> {
  return change(learnerId, id, now, async (tx, row) => {
    const questions = questionsOf(row);
    const asked = questions.find(({ question }) => question.id === questionId);
    if (row.revision !== revision || !asked) throw new LessonChangedError("The quiz has changed.");
    await recordQuestionAnswer(tx, learnerId, { ...asked, quizId: id, response, selfRating });
    const answered = (await getQuizAnswers(tx, learnerId, [id])).get(id)?.size ?? 0;
    if (answered >= questions.length && !row.finishedAt) await tx.update(quiz).set({ finishedAt: now }).where(mine(learnerId, id));
  });
}

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];

/** Opens it if it was not, and does the work. The lock makes two at once wait for each other, and keeps a new file out. */
async function change(learnerId: string, id: string, now: Date, work: (tx: Tx, row: Row) => Promise<void>): Promise<Quiz | null> {
  const db = await getDb();
  try {
    return await db.transaction(async (tx) => {
      await tx.select({ id: quiz.id }).from(quiz).where(mine(learnerId, id)).for("update");
      const row = await findRow(tx, learnerId, id, now);
      if (!row) return null;
      const opened = row.openedAt ?? now;
      if (!row.openedAt) await tx.update(quiz).set({ openedAt: opened }).where(mine(learnerId, id));
      await work(tx, row);
      return readQuiz(tx, { ...row, openedAt: opened });
    });
  } catch (error) {
    if (error instanceof LessonChangedError) return null;
    throw error;
  }
}

const modelAnswerOf = (asked: Pick<AskedQuestion, "question"> | undefined) => (asked?.question.kind === "short" ? asked.question.answer : null);

/** For the learner to compare their own with. It opens the quiz: what was shown must not change after that. */
export async function getModelAnswer(learnerId: string, id: string, { revision, questionId }: Pick<QuizAnswer, "revision" | "questionId">, now = new Date()): Promise<string | null> {
  const quiz = await change(learnerId, id, now, (_, row) => (row.revision === revision ? Promise.resolve() : Promise.reject(new LessonChangedError("The quiz has changed."))));
  return modelAnswerOf(quiz?.questions.find(({ question }) => question.id === questionId));
}

export interface EarlierQuiz {
  id: string;
  day: string;
  title: string;
  isFromBank: boolean;
  /** How many of each. */
  questions: number;
  answered: number;
  gotIt: number;
}

const openedRows = async (learnerId: string) =>
  (await getDb()).select().from(quiz).where(and(eq(quiz.learnerId, learnerId), isNotNull(quiz.openedAt))).orderBy(desc(quiz.day), desc(quiz.createdAt));

/** Every quiz that was opened, the latest first. */
export async function getEarlierQuizzes(learnerId: string): Promise<EarlierQuiz[]> {
  const rows = await openedRows(learnerId);
  const answers = await getQuizAnswers(await getDb(), learnerId, rows.map(({ id }) => id));
  return rows.map((row) => {
    const given = [...(answers.get(row.id)?.values() ?? [])];
    return { id: row.id, day: row.day, title: row.title, isFromBank: row.origin === "bank", questions: questionsOf(row).length, answered: given.length, gotIt: given.filter(({ result }) => result === "got-it").length };
  });
}

export type AskedInQuiz = AskedQuestion & { /** From its latest answer, in the quiz or later. */ progress: QuestionProgress };

/** Every question of the quizzes that were opened, the latest quiz first, and of others as far as the bank asked them. */
export async function getQuizQuestions(learnerId: string, given?: Shelf): Promise<AskedInQuiz[]> {
  const shelf = given ?? (await getShelf(learnerId));
  const opened = shelf.quizzes.filter(({ origin, openedAt }) => origin === "exchange" && openedAt).flatMap(questionsOf);
  const known = new Set<string>();
  const asked = [...opened, ...copiesOn(shelf)].filter(({ question: { id } }) => !known.has(id) && known.add(id));
  const progress = progressOf(asked.map(({ question }) => question), shelf.answers);
  return asked.flatMap((one) => {
    const known = progress.get(one.question.id);
    return known ? [{ ...one, progress: known }] : [];
  });
}

/** Only one that was answered before: anything else would show its answer too early. */
async function findAnswered(learnerId: string, questionId: string): Promise<AskedInQuiz | undefined> {
  return (await getQuizQuestions(learnerId)).find(({ question, progress }) => question.id === questionId && progress.state === "answered");
}

/** On Review. The quiz itself stays as it was. Null when this cannot be answered. */
export async function answerAgain(learnerId: string, { questionId, response, selfRating }: Omit<QuizAnswer, "revision">): Promise<{ question: Question; answer: Answer } | null> {
  const asked = await findAnswered(learnerId, questionId);
  if (!asked) return null;
  try {
    await recordQuestionAnswer(await getDb(), learnerId, { lessonId: asked.lessonId, question: asked.question, quizId: null, response, selfRating });
  } catch (error) {
    if (error instanceof LessonChangedError) return null;
    throw error;
  }
  const answer = (await findAnswered(learnerId, questionId))?.progress.answer;
  return answer ? { question: asked.question, answer } : null;
}

export async function getModelAnswerAgain(learnerId: string, questionId: string): Promise<string | null> {
  return modelAnswerOf(await findAnswered(learnerId, questionId));
}

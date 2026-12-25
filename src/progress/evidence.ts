import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, questionAnswer, type Db, type lessonProgress } from "@/db";
import { openedAmong, passedAmong, readLessonRows, skippedAmong } from "./lessons";

/** One answer as it was saved. */
export interface SavedAnswer {
  questionId: string;
  nodeIds: string[];
  response: unknown;
  result: "got-it" | "partly" | "not-yet";
  /** When it was given. */
  answeredAt: Date;
  /** When one from an interview was compared. Null: when it was given. */
  comparedAt: Date | null;
  /** What it was given in, if not in a lesson or on Review. */
  quizId: string | null;
  interviewId: string | null;
}

/**
 * All that the learner did, as it was saved. A page that says many things about it reads it once and passes it on. These are
 * five queries side by side: what is saved between two of them can be in one and not in the other, until the next time.
 */
export interface Evidence {
  /** In the order they were started. */
  lessons: (typeof lessonProgress.$inferSelect)[];
  /** The ids of the exercises that have passed, whose solution was opened before that, and that were skipped. */
  passed: ReadonlySet<string>;
  opened: ReadonlySet<string>;
  skipped: ReadonlySet<string>;
  /** The oldest first. */
  answers: SavedAnswer[];
}

export async function getEvidence(learnerId: string): Promise<Evidence> {
  const db = await getDb();
  const [lessons, passed, opened, skipped, answers] = await Promise.all([
    readLessonRows(db, learnerId), passedAmong(db, learnerId), openedAmong(db, learnerId), skippedAmong(db, learnerId), readSavedAnswers(db, learnerId),
  ]);
  return { lessons, passed, opened, skipped, answers };
}

/** Every answer the learner gave, or only those to these questions, in the order they were given. */
export async function readSavedAnswers(db: Pick<Db, "select">, learnerId: string, questionIds?: string[]): Promise<SavedAnswer[]> {
  const { questionId, nodeIds, response, result, answeredAt, comparedAt, quizId, interviewId, id } = questionAnswer;
  return db
    .select({ questionId, nodeIds, response, result, answeredAt, comparedAt, quizId, interviewId })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), questionIds && inArray(questionId, questionIds)))
    .orderBy(asc(answeredAt), asc(id));
}

import { desc, eq } from "drizzle-orm";
import { getDb, interview } from "@/db";
import { answersIn, readLessonRows, readSavedAnswers, type Evidence } from "@/progress";
import { findTodaysRow, quizOf, readQuizRows, type Offered, type Quiz } from "./quizzes";

export type InterviewRow = typeof interview.$inferSelect;

/**
 * Every quiz and interview of a learner, as saved, with what they did. A page that says many things about them reads it once
 * and passes it on. Without it each function here reads its own, which is what to do after something was written.
 */
export interface Shelf extends Offered {
  /** The latest first. */
  interviews: readonly InterviewRow[];
  lessons: Evidence["lessons"];
}

export async function getShelf(learnerId: string, evidence?: Pick<Evidence, "answers" | "lessons">): Promise<Shelf> {
  const db = await getDb();
  const [quizzes, interviews, answers, lessons] = await Promise.all([
    readQuizRows(db, learnerId),
    db.select().from(interview).where(eq(interview.learnerId, learnerId)).orderBy(desc(interview.beganAt)),
    evidence?.answers ?? readSavedAnswers(db, learnerId),
    evidence?.lessons ?? readLessonRows(db, learnerId),
  ]);
  return { quizzes, interviews, answers, lessons };
}

/** Looking at it does not open it. `today` is the learner's own day. */
export async function getTodaysQuiz(learnerId: string, today: string, now = new Date(), given?: Shelf): Promise<Quiz | null> {
  const shelf = given ?? (await getShelf(learnerId));
  const row = findTodaysRow(shelf, today, now);
  return row && quizOf(row, answersIn(shelf.answers, "quizId", row.id));
}

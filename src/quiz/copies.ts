import { desc, eq } from "drizzle-orm";
import { getDb, interview, quiz } from "@/db";
import type { AskedQuestion } from "./file";
import { parseQuestions } from "./quizzes";

/**
 * Questions of quizzes as the bank asked them, the latest first. A quiz that was never opened can still
 * change or go with its file, but what the learner was asked stays (ADR 13).
 */
export async function readCopies(learnerId: string): Promise<AskedQuestion[]> {
  const db = await getDb();
  const quizzes = await db.select({ questions: quiz.questions, at: quiz.createdAt }).from(quiz).where(eq(quiz.learnerId, learnerId)).orderBy(desc(quiz.createdAt));
  const interviews = await db.select({ questions: interview.questions, at: interview.beganAt }).from(interview).where(eq(interview.learnerId, learnerId));
  return [...quizzes, ...interviews]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .flatMap(({ questions }) => parseQuestions(questions).filter(({ source }) => source === "quiz"));
}

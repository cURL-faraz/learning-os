import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Question } from "@/content";
import { getDb, questionAnswer, type Db } from "@/db";
import { judge, LessonChangedError, readResponse, type Answer } from "./answers";
import { readAnswersTo, type QuestionProgress } from "./lessons";

// Answers to questions that no lesson holds. They are saved where all answers are, but none of them starts a
// lesson, moves the learner's place or makes a lesson done.

/** How a question from a quiz was answered. */
export interface QuestionAnswer {
  /** The quiz it is given in, or null when it is answered again later. */
  quizId: string | null;
  lessonId: string;
  question: Question;
  response: unknown;
  selfRating?: Answer["result"] | undefined;
}

/** Throws when the answer does not fit the question. In one quiz the first answer to a question stays. */
export async function recordQuestionAnswer(tx: Pick<Db, "insert">, learnerId: string, { quizId, lessonId, question, response, selfRating }: QuestionAnswer): Promise<void> {
  const given = readResponse(question, response);
  if (!given) throw new LessonChangedError(`This answer does not fit the question "${question.id}".`);
  await tx
    .insert(questionAnswer)
    .values({ learnerId, quizId, lessonId, questionId: question.id, nodeIds: question.nodes, response: given, result: judge(question, given, selfRating), answeredAt: sql`clock_timestamp()` })
    .onConflictDoNothing();
}

const responseSchema = z.array(z.string());

/** What was answered in these quizzes, by quiz and question. */
export async function getQuizAnswers(tx: Pick<Db, "select">, learnerId: string, quizIds: string[]): Promise<ReadonlyMap<string, ReadonlyMap<string, Answer>>> {
  const { quizId, questionId, response, result } = questionAnswer;
  const rows = quizIds.length ? await tx.select({ quizId, questionId, response, result }).from(questionAnswer).where(and(eq(questionAnswer.learnerId, learnerId), inArray(quizId, quizIds))) : [];
  const answers = new Map(quizIds.map((id) => [id, new Map<string, Answer>()]));
  for (const row of rows) answers.get(row.quizId ?? "")?.set(row.questionId, { response: responseSchema.parse(row.response), result: row.result });
  return answers;
}

/** The learner's latest answer to each of these questions, wherever it was given. */
export async function getAnswersTo(learnerId: string, questions: Question[]): Promise<ReadonlyMap<string, QuestionProgress>> {
  return readAnswersTo(await getDb(), learnerId, questions);
}

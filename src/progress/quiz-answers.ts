import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Question } from "@/content";
import { getDb, questionAnswer, type Db } from "@/db";
import { judge, LessonChangedError, readResponse, type Answer } from "./answers";
import type { SavedAnswer } from "./evidence";
import { readAnswersTo, type QuestionProgress } from "./lessons";

// Answers to questions that no lesson holds. They are saved where all answers are, but none of them starts a
// lesson, moves the learner's place or makes a lesson done.

/** How a question from a quiz was answered. */
export interface QuestionAnswer {
  /** The quiz it is given in, or null when it is answered again later. */
  quizId: string | null;
  /** The same for a mock interview. */
  interviewId?: string;
  lessonId: string;
  question: Question;
  response: unknown;
  selfRating?: Answer["result"] | undefined;
  /** When it was given, if that was not now. */
  at?: Date | undefined;
  /** When the learner saw the right answer, if that was later. */
  comparedAt?: Date | undefined;
}

/** Throws when the answer does not fit the question. In one quiz or interview the first answer to a question stays. */
export async function recordQuestionAnswer(tx: Pick<Db, "insert">, learnerId: string, { quizId, interviewId, lessonId, question, response, selfRating, at, comparedAt }: QuestionAnswer): Promise<void> {
  const given = readResponse(question, response);
  if (!given) throw new LessonChangedError(`This answer does not fit the question "${question.id}".`);
  await tx
    .insert(questionAnswer)
    .values({ learnerId, quizId, ...(interviewId && { interviewId }), lessonId, questionId: question.id, nodeIds: question.nodes, response: given, result: judge(question, given, selfRating), answeredAt: at ?? sql`clock_timestamp()`, comparedAt: comparedAt ?? null })
    .onConflictDoNothing();
}

const responseSchema = z.array(z.string());

type AnswersIn = ReadonlyMap<string, ReadonlyMap<string, Answer>>;

async function readAnswersIn(tx: Pick<Db, "select">, column: typeof questionAnswer.quizId | typeof questionAnswer.interviewId, learnerId: string, ids: string[]): Promise<AnswersIn> {
  const { questionId, response, result } = questionAnswer;
  const rows = ids.length ? await tx.select({ id: column, questionId, response, result }).from(questionAnswer).where(and(eq(questionAnswer.learnerId, learnerId), inArray(column, ids))) : [];
  const answers = new Map(ids.map((id) => [id, new Map<string, Answer>()]));
  for (const row of rows) answers.get(row.id ?? "")?.set(row.questionId, { response: responseSchema.parse(row.response), result: row.result });
  return answers;
}

/** What was answered in one quiz or interview, by question. */
export const answersIn = (answers: readonly SavedAnswer[], kind: "quizId" | "interviewId", id: string): ReadonlyMap<string, Answer> =>
  new Map(answers.flatMap((one) => (one[kind] === id ? [[one.questionId, { response: responseSchema.parse(one.response), result: one.result }]] : [])));

/** What was answered in these quizzes, by quiz and question. */
export const getQuizAnswers = (tx: Pick<Db, "select">, learnerId: string, ids: string[]) => readAnswersIn(tx, questionAnswer.quizId, learnerId, ids);
/** The same for mock interviews. */
export const getInterviewAnswers = (tx: Pick<Db, "select">, learnerId: string, ids: string[]) => readAnswersIn(tx, questionAnswer.interviewId, learnerId, ids);

/** The learner's latest answer to each of these questions, wherever it was given. */
export async function getAnswersTo(learnerId: string, questions: Question[]): Promise<ReadonlyMap<string, QuestionProgress>> {
  return readAnswersTo(await getDb(), learnerId, questions);
}

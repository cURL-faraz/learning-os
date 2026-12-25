"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import * as quizzes from "@/quiz";
import { syncSoon } from "@/sync";
import { readLessons } from "../learning-state";
import { feedbackOn, type Feedback } from "../lessons/[id]/lesson-view";
import { getLearnerDay } from "../today";
import { viewQuiz, type QuizView } from "./quiz-view";

// Each action checks who asks first. The page only names things, and the quiz is read here. Null means that
// it has changed since the page was opened, or is gone: then nothing was saved.

const quizSchema = z.object({ quizId: z.uuid() });
const questionSchema = z.object({ questionId: z.string().max(300) });
const inQuizSchema = quizSchema.extend({ ...questionSchema.shape, revision: z.int() });
const answerSchema = z.object({
  response: z.array(z.string().max(5000)).min(1).max(50),
  selfRating: z.enum(["got-it", "partly", "not-yet"]).optional(),
});

/** Drops the screens that the browser keeps for its Back button: Today and Review count from this. */
async function shown(quiz: quizzes.Quiz | null): Promise<QuizView | null> {
  if (!quiz) return null;
  revalidatePath("/", "layout");
  return viewQuiz(quiz);
}

/** The page calls it once it is really on the screen: a page that is only loaded ahead opens nothing. */
export async function openQuiz(opened: z.input<typeof quizSchema>): Promise<QuizView | null> {
  const learner = await requireLearner();
  return shown(await quizzes.openQuiz(learner.id, quizSchema.parse(opened).quizId));
}

/** As it is now, for a page that has been open for a while. */
export async function readQuiz(asked: z.input<typeof quizSchema>): Promise<QuizView | null> {
  const learner = await requireLearner();
  const quiz = await quizzes.getQuiz(learner.id, quizSchema.parse(asked).quizId);
  return quiz && viewQuiz(quiz);
}

const placesSchema = z.array(z.object({ kind: z.enum(["quiz", "interview"]), id: z.uuid(), ...questionSchema.shape })).max(200);

/** The learner's own words as they are saved, for places in quizzes and interviews. Null where nothing is. */
export async function readSavedWords(places: z.input<typeof placesSchema>): Promise<(string | null)[]> {
  const learner = await requireLearner();
  return quizzes.getSavedWords(learner.id, placesSchema.parse(places));
}

const answerInQuizSchema = inQuizSchema.extend(answerSchema.shape);

export async function answerQuestion(answered: z.input<typeof answerInQuizSchema>): Promise<QuizView | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { quizId, ...answer } = answerInQuizSchema.parse(answered);
  return shown(await quizzes.answerQuiz(learner.id, quizId, answer));
}

/** For a short question, once the learner wrote their own answer. */
export async function compareAnswer(asked: z.input<typeof inQuizSchema>): Promise<string | null> {
  const learner = await requireLearner();
  const { quizId, ...question } = inQuizSchema.parse(asked);
  return quizzes.getModelAnswer(learner.id, quizId, question);
}

const againSchema = questionSchema.extend(answerSchema.shape);

/** On Review: a question that was answered in a quiz before. */
export async function answerQuestionAgain(answered: z.input<typeof againSchema>): Promise<Feedback | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const again = againSchema.parse(answered);
  const saved = await quizzes.answerAgain(learner.id, again);
  return saved && feedbackOn(saved.question, saved.answer.result);
}

export async function compareAnswerAgain(asked: z.input<typeof questionSchema>): Promise<string | null> {
  const learner = await requireLearner();
  return quizzes.getModelAnswerAgain(learner.id, questionSchema.parse(asked).questionId);
}

/** Gives where today's quiz is: the one made now from the bank, or the one that waits already. */
export async function makeQuiz(): Promise<string> {
  const learner = await requireLearner();
  const id = await quizzes.makeQuiz(learner.id, readLessons, await getLearnerDay());
  revalidatePath("/", "layout");
  return id === null ? "/quiz" : `/quiz/${id}`;
}

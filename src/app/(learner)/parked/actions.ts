"use server";

import { z } from "zod";
import { requireLearner } from "@/auth";
import {
  answerInOwnWords,
  getAnswerProvider,
  getQuestion,
  parkQuestion as park,
  removeQuestion as remove,
  rewordQuestion as reword,
  type Handoff,
  type ParkedQuestion,
} from "@/questions";
import { syncSoon } from "@/sync";
import { readLessonsIfPossible } from "../learning-state";
import { longestAnswer, longestQuestion } from "./limits";

// Each action checks who asks first. What was changed, answered or removed meanwhile on another screen is
// left alone, and the page gets the question as it is now, or null when it is gone.

const id = z.uuid();
const questionText = z.string().trim().min(1).max(longestQuestion);

const parkSchema = z.object({
  lessonId: z.string().max(300),
  id,
  stepTitle: z.string().max(2000),
  /** Empty when the question is about the whole step. */
  quote: z.string().max(20_000),
  before: z.string().max(200),
  after: z.string().max(200),
  question: questionText,
  /** The words of an earlier try with this id. */
  sent: z.string().max(5000).nullish(),
  /** Hand it to the answer provider as well. */
  ask: z.boolean(),
});

/**
 * Saves the question first, whatever comes after. The lesson may have been edited since: it keeps its own words.
 * `ref` is null when this id has other words by now: then nothing is saved.
 */
export async function parkQuestion(parked: z.input<typeof parkSchema>): Promise<{ ref: string | null; handoff: Handoff | null }> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, ask, sent, ...question } = parkSchema.parse(parked);
  const ref = await park(learner.id, lessonId, question, sent);
  return { ref, handoff: ask && ref !== null ? await handOff(learner.id, question.id) : null };
}

const askSchema = z.object({ id });

/** For a question that is parked already. */
export async function askQuestion(asked: z.input<typeof askSchema>): Promise<Handoff | null> {
  const learner = await requireLearner();
  return handOff(learner.id, askSchema.parse(asked).id);
}

async function handOff(learnerId: string, id: string): Promise<Handoff | null> {
  const provider = getAnswerProvider();
  let title: string | undefined;
  const question = await getQuestion(learnerId, id, async (ids) => {
    const lessons = await readLessonsIfPossible(ids);
    title = [...lessons.values()][0]?.title;
    return lessons;
  });
  if (!provider || !question) return null;
  const { ref, quote, lessonId, step, stepTitle } = question;
  return provider.ask({
    ref,
    question: question.question,
    quote,
    lesson: { id: lessonId, title: title ?? lessonId },
    step: { number: step === null ? null : step + 1, title: stepTitle },
  });
}

/** `now` is null when the question is gone. */
export type Saved = { isSaved: true } | { isSaved: false; now: ParkedQuestion | null };

async function savedOrNow(learnerId: string, id: string, isSaved: boolean): Promise<Saved> {
  return isSaved ? { isSaved } : { isSaved, now: await getQuestion(learnerId, id, readLessonsIfPossible) };
}

const rewordSchema = z.object({ id, question: questionText, seen: z.string().max(5000) });

export async function rewordQuestion(changed: z.input<typeof rewordSchema>): Promise<Saved> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { id, question, seen } = rewordSchema.parse(changed);
  return savedOrNow(learner.id, id, await reword(learner.id, id, question, seen));
}

const removeSchema = z.object({ id });

export async function removeQuestion(removed: z.input<typeof removeSchema>): Promise<boolean> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  return remove(learner.id, removeSchema.parse(removed).id);
}

const answerSchema = z.object({ id, answer: z.string().trim().min(1).max(longestAnswer), seen: z.string().max(10_000).nullable() });

/** The learner answers a question in their own words. */
export async function answerQuestion(answered: z.input<typeof answerSchema>): Promise<Saved> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { id, answer, seen } = answerSchema.parse(answered);
  return savedOrNow(learner.id, id, await answerInOwnWords(learner.id, id, answer, seen));
}

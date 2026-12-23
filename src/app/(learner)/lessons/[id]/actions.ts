"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { getLesson, type Lesson, type Question } from "@/content";
import { LessonChangedError, recordAnswer, recordAttempt, recordSkip, recordSolutionOpened, recordStep, type LessonProgress } from "@/progress";
import { feedbackOn, standingOf, type Feedback } from "./lesson-view";
import type { Standing } from "./standing";

// Each action checks who asks first, and reads the lesson itself: the page only names things. What the
// page names may be gone, because the lesson was edited while it was open. Then the action gives null.

const id = z.string().max(300);

const placeSchema = z.object({
  lessonId: id,
  /** The step as the open page shows it. The lesson may have been edited since. */
  step: z.object({ index: z.int().min(0), title: z.string().max(2000), isSeen: z.boolean() }),
  /** The first save after a lesson was opened. */
  isOpening: z.boolean(),
});

/** Remembers where the learner is in a lesson. */
export async function savePlace(place: z.input<typeof placeSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  const { lessonId, step, isOpening } = placeSchema.parse(place);
  const standing = await standingAfter(lessonId, (lesson) => recordStep(learner.id, lesson, step));
  // Makes the browser drop the screens it keeps for its Back button. Once is enough: none of them can
  // come back while the lesson is open, so the later steps need not render anything again.
  if (isOpening) revalidatePath("/", "layout");
  return standing;
}

const questionSchema = z.object({ lessonId: id, questionId: id });

/** The model answer of a short question, for the learner to compare their own with. */
export async function showModelAnswer(asked: z.input<typeof questionSchema>): Promise<string | null> {
  await requireLearner();
  const { lessonId, questionId } = questionSchema.parse(asked);
  return nullIfChanged(async () => {
    const question = findQuestion(await openLesson(lessonId), questionId);
    if (question.kind !== "short") throw new LessonChangedError("Only a short question has a model answer.");
    return question.answer;
  });
}

const answerSchema = questionSchema.extend({
  response: z.array(z.string().max(5000)).min(1).max(50),
  selfRating: z.enum(["got-it", "partly", "not-yet"]).optional(),
});

/** What the learner answered, as the page sends it. */
export type AnswerInput = z.input<typeof answerSchema>;

export async function saveAnswer(answer: AnswerInput): Promise<{ feedback: Feedback; standing: Standing } | null> {
  const learner = await requireLearner();
  const { lessonId, questionId, response, selfRating } = answerSchema.parse(answer);
  return nullIfChanged(async () => {
    const lesson = await openLesson(lessonId);
    const progress = await recordAnswer(learner.id, lesson, { questionId, response, ...(selfRating && { selfRating }) });
    const saved = progress.answers.get(questionId);
    if (!saved) throw new Error("The answer was not saved.");
    return { feedback: feedbackOn(findQuestion(lesson, questionId), saved.result), standing: standingOf(lesson, progress) };
  });
}

const exerciseSchema = z.object({ lessonId: id, exerciseId: id });
const attemptSchema = exerciseSchema.extend({
  passed: z.boolean(),
  durationMs: z.number().min(0).max(3_600_000),
});

export async function saveAttempt(attempt: z.input<typeof attemptSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  const { lessonId, exerciseId, passed, durationMs } = attemptSchema.parse(attempt);
  return standingAfter(lessonId, (lesson) => recordAttempt(learner.id, lesson, exerciseId, { passed, durationMs }));
}

export async function saveSolutionOpened(opened: z.input<typeof exerciseSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  const { lessonId, exerciseId } = exerciseSchema.parse(opened);
  return standingAfter(lessonId, (lesson) => recordSolutionOpened(learner.id, lesson, exerciseId));
}

/** From "Skip for now". */
export async function saveSkip(skipped: z.input<typeof exerciseSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  const { lessonId, exerciseId } = exerciseSchema.parse(skipped);
  return standingAfter(lessonId, (lesson) => recordSkip(learner.id, lesson, exerciseId));
}

function standingAfter(lessonId: string, save: (lesson: Lesson) => Promise<LessonProgress>): Promise<Standing | null> {
  return nullIfChanged(async () => {
    const lesson = await openLesson(lessonId);
    return standingOf(lesson, await save(lesson));
  });
}

async function nullIfChanged<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof LessonChangedError) return null;
    throw error;
  }
}

async function openLesson(lessonId: string): Promise<Lesson> {
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new LessonChangedError("There is no such lesson.");
  return lesson;
}

function findQuestion(lesson: Lesson, questionId: string): Question {
  for (const part of lesson.steps.flatMap(({ core }) => core)) {
    if (part.kind === "question" && part.question.id === questionId) return part.question;
  }
  throw new LessonChangedError("There is no such question in this lesson.");
}

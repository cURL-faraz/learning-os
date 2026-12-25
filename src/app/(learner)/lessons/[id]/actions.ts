"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { codeSchema, resultsSchema, type AttemptList } from "@/attempts";
import { getLesson, type Lesson, type Question } from "@/content";
import { meanings, passStopMark, saveMarks as saveMarksOf } from "@/marks";
import { getAttempts, LessonChangedError, recordAnswer, recordAttempt, recordSkip, recordSolutionOpened, recordStep, type LessonProgress } from "@/progress";
import { syncSoon } from "@/sync";
import { feedbackOn, readStanding, type Feedback } from "./lesson-view";
import type { Standing } from "./standing";

// Each action checks who asks first, and reads the lesson itself: the page only names things. What the
// page names may be gone, because the lesson was edited while it was open. Then the action gives null.
// `syncSoon` works after the response, so it finds what the action saved.

const id = z.string().max(300);
/** The learner came from Review to one thing, and is not working on the lesson. */
const isVisit = z.boolean().optional();

const placeSchema = z.object({
  lessonId: id,
  /** The step as the open page shows it. The lesson may have been edited since. */
  step: z.object({ index: z.int().min(0), title: z.string().max(2000), isSeen: z.boolean() }),
  /** The first save after a lesson was opened. */
  isOpening: z.boolean(),
  isVisit,
});

/** Remembers where the learner is in a lesson. */
export async function savePlace(place: z.input<typeof placeSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, step, isOpening, isVisit } = placeSchema.parse(place);
  const standing = await standingAfter(learner.id, lessonId, async (lesson) => {
    const progress = await recordStep(learner.id, lesson, step, { isVisit });
    if (!isVisit) await passStopMark(learner.id, lesson, step);
    return progress;
  });
  // Makes the browser drop the screens it keeps for its Back button. Once is enough: none of them can
  // come back while the lesson is open, so the later steps need not render anything again.
  if (isOpening) revalidatePath("/", "layout");
  return standing;
}

const text = z.string().max(20_000);
const anchorSchema = z.object({ id: z.uuid(), stepTitle: z.string().max(2000), quote: text.min(1), before: z.string().max(200), after: z.string().max(200) });
const markSchema = z.discriminatedUnion("kind", [
  anchorSchema.extend({ kind: z.literal("highlight"), meaning: z.enum(meanings) }),
  anchorSchema.extend({ kind: z.literal("stop") }),
]);
const marksSchema = z.object({ lessonId: id, save: z.array(markSchema).max(1000), remove: z.array(z.uuid()).max(1000) });

/** Saves what changed in the learner's marks. The lesson may have been edited since: a mark keeps its own words. */
export async function saveMarks(change: z.input<typeof marksSchema>): Promise<void> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, save, remove } = marksSchema.parse(change);
  await saveMarksOf(learner.id, lessonId, { save, remove });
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
  isVisit,
});

/** What the learner answered, as the page sends it. */
export type AnswerInput = z.input<typeof answerSchema>;

export async function saveAnswer(answer: AnswerInput): Promise<{ feedback: Feedback; standing: Standing } | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, questionId, response, selfRating, isVisit } = answerSchema.parse(answer);
  return nullIfChanged(async () => {
    const lesson = await openLesson(lessonId);
    const progress = await recordAnswer(learner.id, lesson, { questionId, response, ...(selfRating && { selfRating }) }, { isVisit });
    const saved = progress.questions.get(questionId)?.answer;
    if (!saved) throw new Error("The answer was not saved.");
    return { feedback: feedbackOn(findQuestion(lesson, questionId), saved.result), standing: await readStanding(learner.id, progress) };
  });
}

const exerciseSchema = z.object({ lessonId: id, exerciseId: id, isVisit });
const attemptSchema = exerciseSchema.extend({
  passed: z.boolean(),
  durationMs: z.number().min(0).max(3_600_000),
  // A page from before these were saved, still open, sends none of them.
  id: z.uuid().optional(),
  code: z.nullish(codeSchema),
  results: z.nullish(resultsSchema),
});

export async function saveAttempt(attempt: z.input<typeof attemptSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, exerciseId, isVisit, ...run } = attemptSchema.parse(attempt);
  return standingAfter(learner.id, lessonId, (lesson) => recordAttempt(learner.id, lesson, exerciseId, run, { isVisit }));
}

const attemptsSchema = z.object({ lessonId: id, exerciseId: id });

/** The learner's latest attempts, from every device. */
export async function showAttempts(asked: z.input<typeof attemptsSchema>): Promise<AttemptList | null> {
  const learner = await requireLearner();
  const { lessonId, exerciseId } = attemptsSchema.parse(asked);
  return nullIfChanged(async () => getAttempts(learner.id, await openLesson(lessonId), exerciseId));
}

export async function saveSolutionOpened(opened: z.input<typeof exerciseSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, exerciseId, isVisit } = exerciseSchema.parse(opened);
  return standingAfter(learner.id, lessonId, (lesson) => recordSolutionOpened(learner.id, lesson, exerciseId, { isVisit }));
}

/** From "Skip for now". */
export async function saveSkip(skipped: z.input<typeof exerciseSchema>): Promise<Standing | null> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, exerciseId, isVisit } = exerciseSchema.parse(skipped);
  return standingAfter(learner.id, lessonId, (lesson) => recordSkip(learner.id, lesson, exerciseId, { isVisit }));
}

function standingAfter(learnerId: string, lessonId: string, save: (lesson: Lesson) => Promise<LessonProgress>): Promise<Standing | null> {
  return nullIfChanged(async () => readStanding(learnerId, await save(await openLesson(lessonId))));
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

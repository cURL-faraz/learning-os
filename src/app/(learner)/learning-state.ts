import { ContentError, ContentSourceError, getContentStatus, getLesson, getRoadmaps, type Lesson, type Roadmap } from "@/content";
import { planReview, type PlannerInput, type ReviewPlan } from "@/planner";
import { getChoices, getProgress, getReview, type Choices, type LessonRecord, type Review } from "@/progress";
import { getOpenInterview, getQuizQuestions, getTodaysQuiz, type Interview, type Quiz } from "@/quiz";
import { getLearnerDay, getToday } from "./today";

export interface LearningState {
  kind: "ready";
  choices: Choices;
  /** Lessons on a roadmap that can be opened, by id. */
  lessons: ReadonlyMap<string, Lesson>;
  /** By lesson id. */
  progress: ReadonlyMap<string, LessonRecord>;
  input: PlannerInput;
}

/** Why there is no roadmap to show. */
export interface NoRoadmap {
  kind: "no-vault" | "no-roadmap" | "broken-roadmap" | "unreadable-vault";
}

/** Everything Today and Roadmap are made from. */
export async function getLearningState(learnerId: string): Promise<LearningState | NoRoadmap> {
  let roadmaps: Roadmap[];
  let hasBrokenRoadmap: boolean;
  try {
    roadmaps = await getRoadmaps();
    const status = await getContentStatus();
    if (!roadmaps.length) return { kind: status ? "no-roadmap" : "no-vault" };
    hasBrokenRoadmap = status?.hasBrokenRoadmap ?? false;
  } catch (error) {
    if (error instanceof ContentError) return { kind: "broken-roadmap" };
    if (error instanceof ContentSourceError) return { kind: "unreadable-vault" };
    throw error;
  }
  const lessons = await readLessons(roadmaps.flatMap(({ layers }) => layers.flatMap(({ nodes }) => nodes.flatMap(({ lesson }) => lesson ?? []))));
  const [choices, progress] = await Promise.all([
    getChoices(learnerId, await getToday()),
    getProgress(learnerId, lessons.values()),
  ]);
  const outlines = new Map(
    [...lessons].map(([id, { title, timeBox, steps }]) => [id, { title, timeBox, steps: steps.length }]),
  );
  const input = { roadmaps, hasBrokenRoadmap, depth: choices.depth, lessons: outlines, progress };
  return { kind: "ready", choices, lessons, progress, input };
}

/** Everything to review, in every lesson the learner started and every quiz, as far as its lesson can be opened. Null when the vault cannot be read. */
export async function getToReview(learnerId: string): Promise<Review | null> {
  const started = await getProgress(learnerId, []);
  const asked = await getQuizQuestions(learnerId);
  return ifVaultCanBeRead(async () => {
    const lessons = await readLessons(started.keys());
    const about = await readLessons(asked.map(({ lessonId }) => lessonId));
    const fromQuizzes = asked.flatMap(({ lessonId, question, progress: { isToReview } }) => {
      const lesson = about.get(lessonId);
      return lesson ? [{ lesson, question, isToReview }] : [];
    });
    return getReview(learnerId, [...lessons.values()], await getLearnerDay(), fromQuizzes);
  });
}

/** What waits outside of lessons and Review. */
export interface Waiting {
  quiz: Quiz | null;
  interview: Interview | null;
}

/** For Today and Stats alike. Null before the first lesson is done. */
export async function getWaiting(learnerId: string): Promise<Waiting | null> {
  const isAnyDone = [...(await getProgress(learnerId, [])).values()].some(({ status }) => status === "done");
  return isAnyDone ? { quiz: await getTodaysQuiz(learnerId, await getToday()), interview: await getOpenInterview(learnerId) } : null;
}

/** What is left of today's portion, for Today and Review alike. What was answered today waits for another day. */
export function planToday({ items, reviewedToday }: Review, minutes: Choices["minutes"]): ReviewPlan {
  const waiting = items.flatMap((item) => (item.kind === "question" && !item.isAnsweredToday ? item.question.kind : []));
  return planReview(waiting, minutes, reviewedToday);
}

/** What the bank needs lessons for. Null when the vault cannot be read. */
export async function ifVaultCanBeRead<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ContentSourceError) return null;
    throw error;
  }
}

/** For questions, which are shown and asked also when their lesson cannot be read now. */
export async function readLessonsIfPossible(ids: string[]): Promise<Map<string, Lesson>> {
  return (await ifVaultCanBeRead(() => readLessons(ids))) ?? new Map<string, Lesson>();
}

/** Those that can be opened, by id. */
export async function readLessons(ids: Iterable<string>): Promise<Map<string, Lesson>> {
  const lessons = new Map<string, Lesson>();
  for (const id of new Set(ids)) {
    try {
      const lesson = await getLesson(id);
      if (lesson) lessons.set(id, lesson);
    } catch (error) {
      // One broken lesson leaves the others usable; the vault's status names it.
      if (!(error instanceof ContentError)) throw error;
    }
  }
  return lessons;
}

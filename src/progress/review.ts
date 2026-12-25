import { and, asc, eq, inArray } from "drizzle-orm";
import type { Exercise, Lesson, Question } from "@/content";
import type { LearnerDay } from "@/days";
import { getDb, questionAnswer } from "@/db";
import { schedulesOf, type Schedule } from "@/schedule";
import type { Evidence } from "./evidence";
import { readWork } from "./lessons";

/** One question or exercise to come back to. Without the earlier answer: it is answered from memory. */
export type ReviewItem = { lesson: Lesson } & (
  | { kind: "question"; question: Question; /** The lesson does not hold it itself. */ isFromQuiz: boolean; /** `due` was Got it the last time, so nothing about it is weak. */ why: "not-got-it" | "due"; /** Or compared, when it was given in an interview. */ isAnsweredToday: boolean }
  | { kind: "exercise"; exercise: Exercise; /** Counted from 0. */ step: number; wasSkipped: boolean }
);

export interface Review {
  /** First the questions, those that are most likely forgotten first and those answered today last, then the exercises. */
  items: ReviewItem[];
  /** The day on which the next of the other questions is due. */
  nextDue: string | null;
  /** What kind of question each one was that was answered or compared today, and answered on an earlier day. */
  reviewedToday: Question["kind"][];
}

/** A question that no lesson holds itself, such as one from a quiz, with the lesson it is about. */
export interface AskedElsewhere {
  lesson: Lesson;
  question: Question;
  /** From its latest answer. */
  isToReview: boolean;
}

/** Everything to review in these lessons and quizzes (ADR 9 and 12). Worked out from what the learner did, and stored nowhere. */
export async function getReview(learnerId: string, lessons: readonly Lesson[], day: LearnerDay, fromQuizzes: readonly AskedElsewhere[] = [], evidence?: Evidence): Promise<Review> {
  const work = await readWork(await getDb(), learnerId, [...lessons], evidence);
  const schedules = evidence ? schedulesOf(evidence.answers, day) : await getSchedules(learnerId, day);
  const parts = lessons.flatMap((lesson) => lesson.steps.flatMap(({ core }, step) => core.map((part) => ({ lesson, step, part }))));
  const asked = [
    ...parts.flatMap(({ lesson, part }) =>
      part.kind === "question" ? { lesson, question: part.question, isFromQuiz: false, isMissed: work.questions.get(part.question.id)?.isToReview ?? false } : []),
    ...fromQuizzes.map(({ isToReview, ...one }) => ({ ...one, isFromQuiz: true, isMissed: isToReview })),
  ];
  const questions: { item: ReviewItem; rank: number }[] = [];
  const reviewedToday: Question["kind"][] = [];
  let nextDue: string | null = null;
  for (const { isMissed, ...one } of asked) {
    const { isDue = false, recall = 0, dueDay, isSeenToday: isAnsweredToday = false, isReviewedToday } = schedules.get(one.question.id) ?? {};
    if (isReviewedToday) reviewedToday.push(one.question.kind);
    // What was missed comes before anything that is only due, but not again on the same day.
    const rank = isAnsweredToday ? 2 : isMissed ? recall - 1 : recall;
    if (isMissed || isDue) questions.push({ item: { kind: "question", ...one, why: isMissed ? "not-got-it" : "due", isAnsweredToday }, rank });
    else if (dueDay && (!nextDue || dueDay < nextDue)) nextDue = dueDay;
  }
  const exercises = parts.flatMap(({ lesson, step, part }): ReviewItem[] => {
    const progress = part.kind === "exercise" ? work.exercises.get(part.exercise.id) : undefined;
    return part.kind === "exercise" && progress?.isToReview ? [{ kind: "exercise", lesson, step, exercise: part.exercise, wasSkipped: progress.state === "skipped" }] : [];
  });
  return { items: [...questions.sort((a, b) => a.rank - b.rank).map(({ item }) => item), ...exercises], nextDue, reviewedToday };
}

/** When each question comes back, by question id: every one that was ever answered, in a lesson or not, or only these. */
export async function getSchedules(learnerId: string, day: LearnerDay, questionIds?: string[]): Promise<ReadonlyMap<string, Schedule>> {
  return schedulesOf(await getAnswerHistory(learnerId, questionIds), day);
}

/** Every answer the learner gave, the oldest first, or only those to these questions. Results are as they were saved. */
export async function getAnswerHistory(learnerId: string, questionIds?: string[]) {
  const { questionId, nodeIds, result, answeredAt, comparedAt, id } = questionAnswer;
  return (await getDb())
    .select({ questionId, nodeIds, result, answeredAt, comparedAt })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), questionIds && inArray(questionId, questionIds)))
    .orderBy(asc(answeredAt), asc(id));
}

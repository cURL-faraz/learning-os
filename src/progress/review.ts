import { and, asc, eq, inArray } from "drizzle-orm";
import type { Exercise, Lesson, Question } from "@/content";
import type { LearnerDay } from "@/days";
import { getDb, questionAnswer } from "@/db";
import { schedulesOf, type Schedule } from "@/schedule";
import { readWork } from "./lessons";

/** One question or exercise to come back to. Without the earlier answer: it is answered from memory. */
export type ReviewItem = { lesson: Lesson; /** Counted from 0. */ step: number } & (
  | { kind: "question"; question: Question; /** `due` was Got it the last time, so nothing about it is weak. */ why: "not-got-it" | "due"; isAnsweredToday: boolean }
  | { kind: "exercise"; exercise: Exercise; wasSkipped: boolean }
);

export interface Review {
  /** First the questions, those that are most likely forgotten first and those answered today last, then the exercises. */
  items: ReviewItem[];
  /** The day on which the next of the other questions is due. */
  nextDue: string | null;
  /** What kind of question each one was that was answered today and on an earlier day. */
  reviewedToday: Question["kind"][];
}

/** Everything to review in these lessons (ADR 9 and 12). Worked out from what the learner did, and stored nowhere. */
export async function getReview(learnerId: string, lessons: readonly Lesson[], day: LearnerDay): Promise<Review> {
  const work = await readWork(await getDb(), learnerId, [...lessons]);
  const schedules = await getSchedules(learnerId, day);
  const questions: { item: ReviewItem; rank: number }[] = [];
  const exercises: ReviewItem[] = [];
  const reviewedToday: Question["kind"][] = [];
  let nextDue: string | null = null;
  for (const lesson of lessons) {
    for (const [step, { core }] of lesson.steps.entries()) {
      for (const part of core) {
        if (part.kind === "question") {
          const { question } = part;
          const { isDue = false, recall = 0, dueDay, lastDay, isReviewedToday } = schedules.get(question.id) ?? {};
          const isMissed = work.questions.get(question.id)?.isToReview ?? false;
          const isAnsweredToday = lastDay === day.today;
          if (isReviewedToday) reviewedToday.push(question.kind);
          // What was missed comes before anything that is only due, but not again on the same day.
          const rank = isAnsweredToday ? 2 : isMissed ? recall - 1 : recall;
          if (isMissed || isDue) questions.push({ item: { kind: "question", lesson, step, question, why: isMissed ? "not-got-it" : "due", isAnsweredToday }, rank });
          else if (dueDay && (!nextDue || dueDay < nextDue)) nextDue = dueDay;
        } else if (part.kind === "exercise") {
          const { exercise } = part;
          const progress = work.exercises.get(exercise.id);
          if (progress?.isToReview) exercises.push({ kind: "exercise", lesson, step, exercise, wasSkipped: progress.state === "skipped" });
        }
      }
    }
  }
  return { items: [...questions.sort((a, b) => a.rank - b.rank).map(({ item }) => item), ...exercises], nextDue, reviewedToday };
}

/** When each question comes back, by question id: every one that was ever answered, in a lesson or not, or only these. */
export async function getSchedules(learnerId: string, day: LearnerDay, questionIds?: string[]): Promise<ReadonlyMap<string, Schedule>> {
  return schedulesOf(await getAnswerHistory(learnerId, questionIds), day);
}

/** Every answer the learner gave, the oldest first, or only those to these questions. Results are as they were saved. */
export async function getAnswerHistory(learnerId: string, questionIds?: string[]) {
  const { questionId, nodeIds, result, answeredAt, id } = questionAnswer;
  return (await getDb())
    .select({ questionId, nodeIds, result, answeredAt })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), questionIds && inArray(questionId, questionIds)))
    .orderBy(asc(answeredAt), asc(id));
}

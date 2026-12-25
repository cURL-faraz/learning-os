import type { Lesson, Question } from "@/content";
import { getQuizQuestions } from "@/quiz";
import { readLessonsIfPossible } from "../learning-state";
import { viewQuestion } from "../lessons/[id]/lesson-view";
import type { ReviewLesson } from "./review-list";

export interface QuizReviewItem {
  lesson: Lesson;
  question: Question;
}

/** The questions from quizzes that are to review, as far as their lesson can be opened. */
export async function getQuizToReview(learnerId: string): Promise<QuizReviewItem[]> {
  const asked = (await getQuizQuestions(learnerId)).filter(({ progress }) => progress.isToReview);
  const lessons = await readLessonsIfPossible(asked.map(({ lessonId }) => lessonId));
  return asked.flatMap(({ lessonId, question }) => {
    const lesson = lessons.get(lessonId);
    return lesson ? [{ lesson, question }] : [];
  });
}

/** Puts them after what their lesson has itself. */
export function withQuizQuestions(shown: readonly ReviewLesson[], items: readonly QuizReviewItem[]): ReviewLesson[] {
  const lessons = new Map(shown.map((lesson) => [lesson.id, lesson]));
  for (const { lesson: { id, title }, question } of items) {
    const lesson = lessons.get(id) ?? { id, title, questions: [], exercises: [] };
    lessons.set(id, { ...lesson, questions: [...lesson.questions, { ...viewQuestion(question), isFromQuiz: true }] });
  }
  return [...lessons.values()];
}

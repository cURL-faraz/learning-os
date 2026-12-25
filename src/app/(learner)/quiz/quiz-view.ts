import { ContentError, ContentSourceError, getLesson } from "@/content";
import type { Quiz } from "@/quiz";
import { viewQuestion, type QuestionView } from "../lessons/[id]/lesson-view";
import { shownDay } from "./shown-day";

export interface QuizQuestionView extends QuestionView {
  /** Null when it cannot be opened now. */
  lesson: { id: string; title: string } | null;
}

/** A quiz as the browser gets it. Only a question that was answered has its answer with it. */
export interface QuizView {
  id: string;
  title: string;
  /** The app made it from the bank. */
  isFromBank: boolean;
  /** Such as "5 January". */
  day: string;
  revision: number;
  isOpened: boolean;
  questions: QuizQuestionView[];
}

export async function viewQuiz({ id, title, isFromBank, day, revision, isOpened, questions }: Quiz): Promise<QuizView> {
  return {
    id, title, isFromBank, day: shownDay(day), revision, isOpened,
    questions: await Promise.all(questions.map(async ({ lessonId, question, answer }) => ({ ...viewQuestion(question, answer), lesson: await linkTo(lessonId) }))),
  };
}

/** Null when it cannot be opened now. */
export async function linkTo(id: string): Promise<QuizQuestionView["lesson"]> {
  try {
    const lesson = await getLesson(id);
    return lesson ? { id, title: lesson.title } : null;
  } catch (error) {
    if (error instanceof ContentError || error instanceof ContentSourceError) return null;
    throw error;
  }
}

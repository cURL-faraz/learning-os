import { ContentError, ContentSourceError, getLesson } from "@/content";
import type { Quiz } from "@/quiz";
import { viewQuestion, type QuestionView } from "../lessons/[id]/lesson-view";

export interface QuizQuestionView extends QuestionView {
  /** Null when it cannot be opened now. */
  lesson: { id: string; title: string } | null;
}

/** A quiz as the browser gets it. Only a question that was answered has its answer with it. */
export interface QuizView {
  id: string;
  title: string;
  /** Such as "5 January". */
  day: string;
  revision: number;
  isOpened: boolean;
  questions: QuizQuestionView[];
}

/** The day as its author wrote it, whatever the time zone. */
export const shownDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export async function viewQuiz({ id, title, day, revision, isOpened, questions }: Quiz): Promise<QuizView> {
  return {
    id, title, day: shownDay(day), revision, isOpened,
    questions: await Promise.all(questions.map(async ({ lessonId, question, answer }) => ({ ...viewQuestion(question, answer), lesson: await linkTo(lessonId) }))),
  };
}

async function linkTo(id: string): Promise<QuizQuestionView["lesson"]> {
  try {
    const lesson = await getLesson(id);
    return lesson ? { id, title: lesson.title } : null;
  } catch (error) {
    if (error instanceof ContentError || error instanceof ContentSourceError) return null;
    throw error;
  }
}

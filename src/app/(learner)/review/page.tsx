import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import type { ReviewItem } from "@/progress";
import { getAllQuestions, getAnswerProvider } from "@/questions";
import { PrimaryLink } from "@/ui";
import { getToReview, readLessonsIfPossible } from "../learning-state";
import { viewQuestion } from "../lessons/[id]/lesson-view";
import { ParkedList } from "../parked/parked-list";
import { getQuizToReview, withQuizQuestions } from "./quiz-questions";
import { ReviewList, type ReviewLesson } from "./review-list";

export const metadata: Metadata = { title: "Review" };

/** Questions to answer again, exercises to go back to and parked questions. It never says how an earlier answer went. */
export default async function ReviewPage() {
  const { id } = await requireLearner();
  const items = await getToReview(id);
  if (items === null) {
    return (
      <>
        <h1>The vault could not be read</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">Your progress is safe. Reading it again often helps.</p>
        <PrimaryLink href="/roadmap#vault">See what to do</PrimaryLink>
      </>
    );
  }
  const titles = new Map<string, string>();
  const questions = await getAllQuestions(id, async (ids) => {
    const lessons = await readLessonsIfPossible(ids);
    for (const [lessonId, { title }] of lessons) titles.set(lessonId, title);
    return lessons;
  });
  return (
    <>
      <ReviewList lessons={withQuizQuestions(byLesson(items), await getQuizToReview(id))} hasParked={questions.length > 0} />
      <ParkedList questions={questions} titles={Object.fromEntries(titles)} askName={getAnswerProvider()?.name ?? null} />
    </>
  );
}

function byLesson(items: ReviewItem[]): ReviewLesson[] {
  const lessons = new Map<string, ReviewLesson>();
  for (const item of items) {
    const { id, title } = item.lesson;
    const lesson = lessons.get(id) ?? { id, title, questions: [], exercises: [] };
    lessons.set(id, lesson);
    if (item.kind === "question") lesson.questions.push(viewQuestion(item.question));
    else lesson.exercises.push({ id: item.exercise.id, title: item.exercise.title, step: item.step + 1, wasSkipped: item.wasSkipped });
  }
  return [...lessons.values()];
}

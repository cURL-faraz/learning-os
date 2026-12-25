import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { planReview, portionOf } from "@/planner";
import { getChoices, type ReviewItem } from "@/progress";
import { getAllQuestions, getAnswerProvider } from "@/questions";
import { PrimaryLink } from "@/ui";
import { getToReview, planToday, readLessonsIfPossible } from "../learning-state";
import { viewQuestion } from "../lessons/[id]/lesson-view";
import { ParkedList } from "../parked/parked-list";
import { StudyTimer } from "../study-time/study-timer";
import { whenIs } from "../time-zone";
import { getToday } from "../today";
import { ReviewList, type ReviewLesson } from "./review-list";
import { topicFirst } from "./topic";

export const metadata: Metadata = { title: "Review" };

/**
 * Questions to answer again, exercises to go back to and parked questions. It never says how an earlier
 * answer went. With a `topic`, the id of a node, the first portion is the questions about it.
 */
export default async function ReviewPage({ searchParams }: { searchParams?: Promise<{ topic?: string | string[] }> } = {}) {
  const { id } = await requireLearner();
  const review = await getToReview(id);
  if (review === null) {
    return (
      <>
        <h1>The vault could not be read</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">Your progress is safe. Reading it again often helps.</p>
        <PrimaryLink href="/roadmap#vault">See what to do</PrimaryLink>
      </>
    );
  }
  const today = await getToday();
  const { nextDue } = review;
  const { topic } = (await searchParams) ?? {};
  const { items, about } = typeof topic === "string" ? topicFirst(topic, review.items) : { items: review.items, about: [] };
  const { minutes } = await getChoices(id, today);
  const portion = (some: readonly ReviewItem[]) => planReview(some.flatMap((item) => (item.kind === "question" ? item.question.kind : [])), minutes).questions;
  // As many as Today proposes, so that both say the same. Who comes for more once that is done gets a new portion.
  const first = about.length ? portion(about) : planToday(review, minutes).questions || portion(items);
  const titles = new Map<string, string>();
  const questions = await getAllQuestions(id, async (ids) => {
    const lessons = await readLessonsIfPossible(ids);
    for (const [lessonId, { title }] of lessons) titles.set(lessonId, title);
    return lessons;
  });
  return (
    <>
      <ReviewList lessons={byLesson(items, first)} hasParked={questions.length > 0} next={nextDue && whenIs(nextDue, today)} />
      <ParkedList questions={questions} titles={Object.fromEntries(titles)} askName={getAnswerProvider()?.name ?? null} />
      {items.length + questions.length > 0 && <StudyTimer kind="review" />}
    </>
  );
}

function byLesson(items: ReviewItem[], first: number): ReviewLesson[] {
  let place = 0;
  const lessons = new Map<string, ReviewLesson>();
  for (const item of items) {
    const { id, title } = item.lesson;
    const lesson = lessons.get(id) ?? { id, title, questions: [], exercises: [] };
    lessons.set(id, lesson);
    if (item.kind === "question") lesson.questions.push({ ...viewQuestion(item.question), portion: portionOf(place++, first), isFromQuiz: item.isFromQuiz });
    else lesson.exercises.push({ id: item.exercise.id, title: item.exercise.title, step: item.step + 1, wasSkipped: item.wasSkipped });
  }
  return [...lessons.values()];
}

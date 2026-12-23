import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import type { ReviewItem } from "@/progress";
import { PrimaryLink } from "@/ui";
import { getToReview } from "../learning-state";
import { viewQuestion } from "../lessons/[id]/lesson-view";
import { ReviewList, type ReviewLesson } from "./review-list";

export const metadata: Metadata = { title: "Review" };

/** Questions to answer again and exercises to go back to. It never says how an earlier answer went. */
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
  return <ReviewList lessons={byLesson(items)} />;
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

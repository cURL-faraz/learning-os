import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { requireLearner } from "@/auth";
import { getEarlierQuizzes, getTodaysQuiz } from "@/quiz";
import { lookForQuiz, type QuizLook } from "@/sync";
import { PrimaryLink } from "@/ui";
import { LostWords } from "./lost-words";

export const metadata: Metadata = { title: "Quiz" };

/** Goes to the quiz that is offered. The exchange is looked at too, and nothing here waits for that. */
export default async function QuizPage() {
  const { id } = await requireLearner();
  const quiz = await getTodaysQuiz(id);
  if (quiz) {
    after(() => lookForQuiz(id));
    redirect(`/quiz/${quiz.id}`);
  }
  const earlier = await getEarlierQuizzes(id);
  return (
    <>
      <h1>No quiz for now</h1>
      <p role="status" className="text-muted mt-5 mb-8 max-w-[42ch] text-xl leading-normal">
        <Suspense fallback="Looking for a new one…"><AfterLooking learnerId={id} /></Suspense>
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <PrimaryLink href="/">Go to Today</PrimaryLink>
        {earlier.length > 0 && <Link href="/quiz/earlier" className="inline-flex min-h-12 items-center underline underline-offset-4">Earlier quizzes</Link>}
      </div>
      <LostWords known={earlier.map(({ id }) => id)} />
    </>
  );
}

/** Comes after the rest of the page: the quiz that has just arrived, or why there is none. */
async function AfterLooking({ learnerId }: { learnerId: string }) {
  const look = await lookForQuiz(learnerId);
  const quiz = await getTodaysQuiz(learnerId);
  if (quiz) redirect(`/quiz/${quiz.id}`);
  return outcomes[look];
}

const outcomes: Record<QuizLook, string> = {
  "no-exchange": "Quizzes arrive through the exchange, and none is connected.",
  failed: "The exchange could not be read just now. The app tries again while you use it.",
  "still-looking": "Still looking. Open this page again in a moment.",
  looked: "The next one is here when it arrives. A day without a quiz is just a day.",
};

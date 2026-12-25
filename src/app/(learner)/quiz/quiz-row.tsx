import Link from "next/link";
import { getTodaysQuiz, isOfToday } from "@/quiz";
import { count } from "@/words";
import { shownDay } from "./shown-day";

/** One quiet line on Today while a quiz waits or is half done. */
export async function QuizRow({ learnerId }: { learnerId: string }) {
  const quiz = await getTodaysQuiz(learnerId);
  if (!quiz) return null;
  const all = quiz.questions.length;
  const left = quiz.questions.filter(({ answer }) => !answer).length;
  const isBegun = left < all;
  return (
    <section aria-labelledby="quiz" className="border-line mt-12 border-t pt-8">
      <h2 id="quiz" className="text-lg font-semibold">Quiz</h2>
      <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
        <span>{!isOfToday(quiz) && `From ${shownDay(quiz.day)}, `}{isBegun ? `${left} of ${count(all, "question")} left` : count(all, "question")}</span>
        <Link href="/quiz" prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-4">{isBegun ? "Go on" : "Take the quiz"}</Link>
      </div>
    </section>
  );
}

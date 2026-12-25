import type { ReactNode } from "react";
import { isOfToday, type Quiz } from "@/quiz";
import { PathAhead, PrimaryLink } from "@/ui";
import { count } from "@/words";
import { shownDay } from "./shown-day";

/** How far it is, in words, and what the link to it says. */
export function describeQuiz(quiz: Quiz, today: string) {
  const all = quiz.questions.length;
  const left = quiz.questions.filter(({ answer }) => !answer).length;
  const isBegun = left < all;
  return {
    amount: `${!isOfToday(quiz, today) ? `From ${shownDay(quiz.day)}, ` : ""}${isBegun ? `${left} of ${count(all, "question")} left` : count(all, "question")}`,
    action: isBegun ? "Go on" : "Take the quiz",
    left,
    isBegun,
  };
}

/** The main thing on Today when every lesson is done and nothing is left to review now. */
export function QuizCard({ quiz, today, reason, beside }: { quiz: Quiz; today: string; reason: string; beside: ReactNode }) {
  const { amount, action, left } = describeQuiz(quiz, today);
  return (
    <section
      aria-labelledby="quiz"
      className="bg-surface border-line grid items-center gap-x-10 gap-y-8 rounded-2xl border p-6 sm:p-10 md:grid-cols-[1fr_auto]"
    >
      <div>
        <h1 id="quiz">A quiz is waiting</h1>
        <p className="mt-4 text-xl font-semibold">{amount}</p>
        <p className="text-muted mt-2 mb-8 max-w-[44ch]">{reason} A short quiz helps you keep what you learned.</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <PrimaryLink href="/quiz" size="large" prefetch={false}>{action}</PrimaryLink>
          {beside}
        </div>
      </div>
      <PathAhead slabs={Array.from({ length: Math.min(left, 6) }, () => "now" as const)} className="hidden max-h-60 w-56 md:block" />
    </section>
  );
}

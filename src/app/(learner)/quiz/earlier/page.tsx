import type { Metadata } from "next";
import Link from "next/link";
import { requireLearner } from "@/auth";
import { getEarlierQuizzes, type EarlierQuiz } from "@/quiz";
import { PrimaryLink } from "@/ui";
import { shownDay } from "../shown-day";

export const metadata: Metadata = { title: "Earlier quizzes" };

export default async function EarlierQuizzesPage() {
  const { id } = await requireLearner();
  const quizzes = await getEarlierQuizzes(id);
  return (
    <div className="mx-auto max-w-[42rem]">
      <h1>Earlier quizzes</h1>
      <p className="text-muted mt-4 text-xl leading-normal">{quizzes.length ? "Open one to read its solutions." : "The quizzes you took are here."}</p>
      {quizzes.length ? (
        <ul role="list" className="divide-line border-line mt-8 divide-y border-y">
          {quizzes.map((quiz) => (
            <li key={quiz.id}>
              <Link href={`/quiz/${quiz.id}`} className="group flex min-h-16 flex-wrap items-baseline justify-between gap-x-6 py-4">
                <span dir="auto" className="group-hover:text-focus min-w-0 flex-1 basis-60 font-medium break-words underline underline-offset-4 transition-colors">{quiz.title}</span>
                <span className="text-muted">{shownDay(quiz.day)}, {howItWent(quiz)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-8"><PrimaryLink href="/">Go to Today</PrimaryLink></div>
      )}
    </div>
  );
}

const howItWent = ({ questions, answered, gotIt }: EarlierQuiz) => (answered === 0 ? "nothing answered" : answered < questions ? `${answered} of ${questions} answered` : `${gotIt} of ${questions} got it`);

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { requireLearner } from "@/auth";
import { getBankOffer, getEarlierQuizzes, getTodaysQuiz } from "@/quiz";
import { lookForQuiz, type QuizLook } from "@/sync";
import { PrimaryLink } from "@/ui";
import { count } from "@/words";
import { ifVaultCanBeRead, readLessons } from "../learning-state";
import { getLearnerDay, getToday } from "../today";
import { makeQuiz } from "./actions";
import { LostWords } from "./lost-words";
import { StartButton } from "./start-button";
import { describeTooFew } from "./too-few";

export const metadata: Metadata = { title: "Quiz" };

const link = "inline-flex min-h-12 items-center underline underline-offset-4";

/** Goes to the quiz that is offered. The exchange is looked at too, and nothing here waits for that. */
export default async function QuizPage() {
  const { id } = await requireLearner();
  const quiz = await getTodaysQuiz(id, await getToday());
  if (quiz) {
    after(() => lookForQuiz(id));
    redirect(`/quiz/${quiz.id}`);
  }
  const earlier = await getEarlierQuizzes(id);
  return (
    <>
      <h1>No quiz for now</h1>
      <Suspense fallback={<Outcome text="Looking for a new one…" />}><AfterLooking learnerId={id} /></Suspense>
      <div className="border-line mt-12 flex flex-wrap items-center gap-x-6 border-t pt-4">
        <Link href="/interview" className={link}>Mock interview</Link>
        {earlier.length > 0 && <Link href="/quiz/earlier" className={link}>Earlier quizzes</Link>}
      </div>
      <LostWords known={earlier.map(({ id }) => id)} />
    </>
  );
}

/** Comes after the rest of the page: the quiz that has just arrived, or why there is none and what the app can do. */
async function AfterLooking({ learnerId }: { learnerId: string }) {
  const look = await lookForQuiz(learnerId);
  const day = await getLearnerDay();
  const quiz = await getTodaysQuiz(learnerId, day.today);
  if (quiz) redirect(`/quiz/${quiz.id}`);
  const offer = await ifVaultCanBeRead(() => getBankOffer(learnerId, readLessons, day));
  if (offer?.kind === "ready") {
    return <Outcome text={outcomes[look]} offer={`Or the app puts one together now: ${count(offer.questions, "question")} from your done lessons and earlier quizzes.`} />;
  }
  if (offer?.kind === "had-one") return <Outcome text={outcomes[look]} more="You finished a quiz today, and one a day is enough." />;
  return (
    <Outcome
      text={outcomes[look]}
      more={offer ? `The app cannot make one itself yet. ${describeTooFew(offer, day.today)}` : "The app cannot make one itself now, because the vault could not be read."}
    />
  );
}

function Outcome({ text, offer, more }: { text: string; offer?: string; more?: string }) {
  return (
    <>
      <p role="status" className="text-muted mt-5 max-w-[42ch] text-xl leading-normal">{text}</p>
      {(offer ?? more) !== undefined && <p className={`${offer === undefined ? "text-muted" : "text-xl leading-normal"} mt-4 max-w-[52ch]`}>{offer ?? more}</p>}
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        {offer === undefined ? <PrimaryLink href="/">Go to Today</PrimaryLink> : (
          <>
            <StartButton make={makeQuiz}>Make a quiz</StartButton>
            <Link href="/" className={link}>Go to Today</Link>
          </>
        )}
      </div>
    </>
  );
}

const outcomes: Record<QuizLook, string> = {
  "no-exchange": "Quizzes arrive through the exchange, and none is connected.",
  failed: "The exchange could not be read just now. The app tries again while you use it.",
  "still-looking": "Still looking. Open this page again in a moment.",
  looked: "The next one is here when it arrives. A day without a quiz is just a day.",
};

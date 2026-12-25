import Link from "next/link";
import type { Interview, Quiz } from "@/quiz";
import { count } from "@/words";
import { describeOpen } from "../interview/interview-row";
import { describeQuiz } from "./quiz-card";

interface Props {
  /** The one that waits or is half done. */
  quiz: Quiz | null;
  /** The one that is not finished. */
  interview: Interview | null;
  /** How many questions a quiz from the bank would have. Null when the app can make none now. */
  canMake: number | null;
  /** The quiz is the main thing above, and is not said again. */
  isQuizAbove: boolean;
  today: string;
}

const link = "inline-flex min-h-11 items-center underline underline-offset-4";

/** The one quiet way from Today to quizzes and interviews, in the words that are true now. */
export function WayIn({ quiz, interview, canMake, isQuizAbove, today }: Props) {
  if (isQuizAbove && !interview) return null;
  if (!quiz && !interview && canMake === null) {
    return (
      <p className="border-line mt-12 border-t pt-4">
        <Link href="/quiz" prefetch={false} className={link}>Quiz and mock interview</Link>
      </p>
    );
  }
  const waiting = quiz && !isQuizAbove ? describeQuiz(quiz, today) : null;
  const open = interview && describeOpen(interview);
  const name = interview && isQuizAbove ? "Mock interview" : waiting && !open ? "Quiz" : "Quiz and mock interview";
  const text = open ? (isQuizAbove ? open.text : open.sentence) : (waiting?.amount ?? `The app can make a quiz of ${count(canMake ?? 0, "question")}`);
  return (
    <section aria-labelledby="way-in" className="border-line mt-12 border-t pt-8">
      <h2 id="way-in" className="text-lg font-semibold">{name}</h2>
      <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
        <span>{text}</span>
        <span className="flex flex-wrap gap-x-6">
          {interview && <Link href={`/interview/${interview.id}`} prefetch={false} className={link}>{open?.action}</Link>}
          {!isQuizAbove && (
            <Link href="/quiz" prefetch={false} className={link}>
              {waiting ? (interview && waiting.isBegun ? "Go on with the quiz" : waiting.action) : "Go to the quiz"}
            </Link>
          )}
        </span>
      </div>
    </section>
  );
}

import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { PrimaryLink } from "@/ui";
import { openQuestion, QuestionCard } from "../lessons/[id]/question-card";
import { AfterQuestion } from "./after-question";
import type { QuizQuestionView } from "./quiz-view";

/** Said wherever such a quiz is shown. */
export const fromBank = "The app put this quiz together from your done lessons and earlier quizzes.";

interface Props {
  quizId: string;
  /** Stands over the title, such as "Quiz of 5 January". */
  over: string;
  title: string;
  /** Where the questions come from, if that needs a word. */
  note?: string | undefined;
  /** At least one. */
  questions: readonly QuizQuestionView[];
  heading: Ref<HTMLHeadingElement>;
  /** There are others to look at. */
  hasEarlier: boolean;
  /** Stands before the solutions. */
  children?: ReactNode;
}

const link = "inline-flex min-h-12 items-center underline underline-offset-4";

/** How the quiz went, what to look at again, and every solution. */
export function QuizEnd({ quizId, over, title, note, questions, heading, hasEarlier, children }: Props) {
  const again = questions.filter(({ earlier }) => earlier?.feedback.result !== "got-it");
  // Review only has what belongs to a lesson that is there.
  const comingBack = again.filter(({ lesson }) => lesson).length;
  return (
    <>
      <p className="text-muted">{over}</p>
      <h1 dir="auto" className="mt-1 text-3xl sm:text-4xl">{title}</h1>
      {note !== undefined && <p className="text-muted mt-3">{note}</p>}
      <div className="bg-surface border-line mt-8 rounded-2xl border p-6 sm:p-8">
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          {questions.length - again.length} of {questions.length} got it
        </h2>
        {again.length > 0 && (
          <section aria-labelledby="again" className="mt-5">
            <h3 id="again" className="font-semibold">To look at again</h3>
            <ul className="divide-line border-line mt-2 divide-y border-y">
              {again.map(({ id, prompt, lesson }) => (
                <li key={id} className="py-3">
                  <p dir="auto" className="line-clamp-2 break-words">{prompt}</p>
                  {lesson && <Link href={`/lessons/${lesson.id}`} className="text-muted hover:text-ink inline-flex min-h-11 items-center underline underline-offset-4"><span dir="auto">{lesson.title}</span></Link>}
                </li>
              ))}
            </ul>
            {comingBack > 0 && (
              <p className="text-muted mt-3">{comingBack < again.length ? "Those with a lesson come back on Review." : "What you did not get yet comes back on Review."}</p>
            )}
          </section>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
          {hasEarlier && <Link href="/quiz/earlier" className={link}>Earlier quizzes</Link>}
          <Link href="/interview" className={link}>Mock interview</Link>
        </div>
      </div>
      {children}
      <h2 className="mt-12 text-2xl font-semibold tracking-tight">Solutions</h2>
      <div className="mt-6 grid grid-cols-1 gap-10">
        {questions.map((question) => (
          <div key={question.id}>
            <QuestionCard
              lessonId={question.lesson?.id ?? ""}
              question={question}
              state={openQuestion(question)}
              onChange={() => undefined}
              onSave={() => Promise.resolve(null)}
              onLessonChanged={() => undefined}
              canAnswerAgain={false}
            />
            <AfterQuestion quizId={quizId} question={question} />
          </div>
        ))}
      </div>
    </>
  );
}

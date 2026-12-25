import Link from "next/link";
import type { Ref } from "react";
import { PrimaryLink } from "@/ui";
import { openQuestion, QuestionCard } from "../lessons/[id]/question-card";
import { AfterQuestion } from "./after-question";
import type { QuizView } from "./quiz-view";

interface Props {
  quiz: QuizView;
  heading: Ref<HTMLHeadingElement>;
  /** There are others to look at. */
  hasEarlier: boolean;
}

const link = "inline-flex min-h-12 items-center underline underline-offset-4";

/** How the quiz went, what to look at again, and every solution. */
export function QuizEnd({ quiz, heading, hasEarlier }: Props) {
  const { id, title, day, questions } = quiz;
  const again = questions.filter(({ earlier }) => earlier?.feedback.result !== "got-it");
  // Review only has what belongs to a lesson that is there.
  const comingBack = again.filter(({ lesson }) => lesson).length;
  return (
    <>
      <p className="text-muted">Quiz of {day}</p>
      <h1 dir="auto" className="mt-1 text-3xl sm:text-4xl">{title}</h1>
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
        </div>
      </div>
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
            <AfterQuestion quizId={id} question={question} />
          </div>
        ))}
      </div>
    </>
  );
}

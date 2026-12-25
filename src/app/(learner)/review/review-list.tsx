"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PrimaryButton, PrimaryLink } from "@/ui";
import { amounts, listOf } from "@/words";
import { saveAnswer, type AnswerInput } from "../lessons/[id]/actions";
import type { QuestionView } from "../lessons/[id]/lesson-view";
import { openQuestion, QuestionCard, type QuestionState } from "../lessons/[id]/question-card";
import { useDrafts } from "../parked/drafts";
import { answerQuestionAgain, compareAnswerAgain } from "../quiz/actions";
import { takeIn } from "./take-in";

export interface ReviewLesson {
  id: string;
  title: string;
  /** One from a quiz has its answer there, and not in the lesson. */
  questions: (QuestionView & { isFromQuiz?: boolean })[];
  /** The step is counted from 1. */
  exercises: { id: string; title: string; step: number; wasSkipped: boolean }[];
}

/** A question answered here stays to be read, but no longer counts once it is right. */
export function ReviewList(props: { lessons: ReviewLesson[]; hasParked: boolean }) {
  const [questions, setQuestions] = useState<Readonly<Record<string, QuestionState>>>({});
  const [{ lessons, from }, setShown] = useState({ lessons: props.lessons, from: props.lessons });
  // Newer data comes when something the learner did just before was still being saved.
  if (from !== props.lessons) {
    setShown({ lessons: takeIn(lessons, props.lessons, (id) => id in questions), from: props.lessons });
  }
  /** How each question went that was answered here, also while it is being answered once more. */
  const [results, setResults] = useState<Readonly<Record<string, string>>>({});
  const [hasChanged, setChanged] = useState(false);

  // On leaving: the screen that comes next may have been read before the last answer was saved, and the
  // browser keeps a copy of Today and of this one.
  const router = useRouter();
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => { void saving.current.then(() => { router.refresh(); }); }, [router]);

  const save = async (answer: AnswerInput, isFromQuiz = false) => {
    const sent = isFromQuiz ? answerQuestionAgain(answer) : saveAnswer({ ...answer, isVisit: true }).then((saved) => saved?.feedback ?? null);
    saving.current = Promise.allSettled([saving.current, sent]);
    const feedback = await sent;
    if (feedback) setResults((all) => ({ ...all, [answer.questionId]: feedback.result }));
    return feedback;
  };

  const questionsLeft = lessons.flatMap((lesson) => lesson.questions).filter(({ id }) => results[id] !== "got-it").length;
  const left = amounts(lessons.flatMap(({ exercises }) => exercises).length, questionsLeft);
  const hasKept = useDrafts().length > 0;
  if (!lessons.length && (props.hasParked || hasKept)) {
    return (
      <div className="mx-auto max-w-[42rem]">
        <h1>Review</h1>
        <p className="text-muted mt-4 text-xl">No answers or exercises to go back to. {props.hasParked ? "Your parked questions are here." : "What you typed in and did not save is here."}</p>
      </div>
    );
  }
  if (!lessons.length) {
    return (
      <>
        <h1>Nothing to review</h1>
        <p className="text-muted mt-5 mb-8 max-w-[42ch] text-xl leading-normal">
          Answers that were “Partly” or “Not yet” come here, and exercises you skipped or whose solution you opened before they passed.
        </p>
        <PrimaryLink href="/">Go to Today</PrimaryLink>
      </>
    );
  }
  return (
    <div className="mx-auto max-w-[42rem]">
      <h1>Review</h1>
      <p role="status" className="text-muted mt-4 text-xl">
        {left.length ? `${listOf(left)} to review.` : "Nothing left to review."}
      </p>
      {left.length === 0 && (
        <div className="mt-6">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
        </div>
      )}
      {lessons.map((lesson) => (
        <section key={lesson.id} aria-labelledby={`lesson-${lesson.id}`} className="mt-12">
          <h2 id={`lesson-${lesson.id}`} dir="auto" className="text-2xl font-semibold tracking-tight">{lesson.title}</h2>
          <div className="mt-6 grid gap-8">
            {lesson.exercises.map(({ id, title, step, wasSkipped }) => (
              <div key={id} className="border-line flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t pt-6">
                <div className="min-w-0">
                  <h3 dir="auto" className="text-lg leading-snug font-semibold">{title}</h3>
                  <p className="text-muted mt-1">{wasSkipped ? "Exercise, skipped for now" : "Exercise, solution opened before it passed"}</p>
                </div>
                <Link
                  href={`/lessons/${lesson.id}?step=${step}`}
                  aria-label={`Open step ${step}: ${title}`}
                  className="border-edge hover:border-focus inline-flex min-h-12 items-center rounded-lg border px-5 font-medium transition-colors"
                >
                  Open step {step}
                </Link>
              </div>
            ))}
            {lesson.questions.map((question) => (
              <div key={question.id}>
                <QuestionCard
                  lessonId={lesson.id}
                  question={question}
                  state={questions[question.id] ?? openQuestion(question)}
                  onChange={(state) => { setQuestions((all) => ({ ...all, [question.id]: state })); }}
                  onSave={(answer) => save(answer, question.isFromQuiz)}
                  {...(question.isFromQuiz && { onCompare: () => compareAnswerAgain({ questionId: question.id }) })}
                  onLessonChanged={() => { setChanged(true); }}
                />
                {questions[question.id]?.feedback && (
                  <p className="text-muted mt-1">
                    {results[question.id] === "got-it" ? "This one is off your list." : "This one stays on your list for another time."}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
      <div role="status" className="bg-paper sticky bottom-0 mt-10">
        {hasChanged && (
          <div className="border-line flex items-center gap-4 border-t py-3">
            <span>This question has changed.</span>
            <PrimaryButton isQuiet onClick={() => { window.location.reload(); }}>Open Review again</PrimaryButton>
          </div>
        )}
      </div>
    </div>
  );
}

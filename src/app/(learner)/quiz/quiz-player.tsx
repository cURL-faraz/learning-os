"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PrimaryButton } from "@/ui";
import type { AnswerInput } from "../lessons/[id]/actions";
import { openQuestion, QuestionCard, type QuestionState } from "../lessons/[id]/question-card";
import { answerQuestion, compareAnswer, openQuiz } from "./actions";
import { AfterQuestion } from "./after-question";
import { QuizEnd } from "./quiz-end";
import type { QuizView } from "./quiz-view";
import { useKeptWords, useQuizWords } from "./use-quiz-words";

/** What was answered on any screen stays answered, whichever reply comes last. */
function newer(old: QuizView, fresh: QuizView): QuizView {
  if (old.revision !== fresh.revision) return old.revision > fresh.revision ? old : fresh;
  const known = new Map(old.questions.map(({ id, earlier }) => [id, earlier]));
  return { ...fresh, isOpened: old.isOpened || fresh.isOpened, questions: fresh.questions.map((one) => ({ ...one, earlier: one.earlier ?? known.get(one.id) ?? null })) };
}

/** One question at a time, then how it went. It goes on where the learner was, on any device. */
export function QuizPlayer(props: { quiz: QuizView; hasEarlier: boolean }) {
  const [{ quiz, from }, setShown] = useState({ quiz: props.quiz, from: props.quiz });
  if (from !== props.quiz) setShown({ quiz: newer(quiz, props.quiz), from: props.quiz });
  const take = (fresh: QuizView) => { setShown((now) => ({ ...now, quiz: newer(now.quiz, fresh) })); };

  const { id, isOpened, revision } = quiz;
  const isFinished = quiz.questions.every(({ earlier }) => earlier);
  useEffect(() => {
    if (isOpened) return;
    // When this fails, the first answer opens it.
    void openQuiz({ quizId: id }).then((fresh) => { if (fresh) take(fresh); }, () => undefined);
  }, [id, isOpened]);

  // Another tab or device may have answered some meanwhile.
  const router = useRouter();
  useEffect(() => {
    if (isFinished) return;
    const look = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [isFinished, router]);

  return <Questions key={revision} quiz={quiz} take={take} hasEarlier={props.hasEarlier} />;
}

const inOrder = (texts: readonly string[]) => JSON.stringify([...texts].sort());

function Questions({ quiz, take, hasEarlier }: { quiz: QuizView; take: (fresh: QuizView) => void; hasEarlier: boolean }) {
  const { id: quizId, revision, questions } = quiz;
  const [states, setStates] = useState<Readonly<Record<string, QuestionState>>>({});
  /** The one the learner is at. It stays until they go on, also when it is answered. */
  const [heldId, setHeld] = useState<string | null>(null);
  /** Questions that had an answer from another screen when this one sent its own. */
  const [overruled, setOverruled] = useState<readonly string[]>([]);
  const [hasChanged, setChanged] = useState(false);
  const words = useQuizWords(quizId);
  const place = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLHeadingElement>(null);

  const question = questions.find(({ id }) => id === heldId) ?? questions.find(({ earlier }) => !earlier);
  const kept = useKeptWords(quizId, question?.id ?? "");
  if (!question) return <QuizEnd quiz={quiz} heading={end} hasEarlier={hasEarlier} />;

  const { id: questionId } = question;
  const state = states[questionId] ?? (question.kind === "short" && !question.earlier && kept ? { response: [kept] } : openQuestion(question));
  const isLast = questions.every(({ id, earlier }) => earlier ?? id === questionId);

  const change = (next: QuestionState) => {
    setHeld(questionId);
    setStates((all) => ({ ...all, [questionId]: next }));
    if (question.kind === "short" && !next.feedback && next.modelAnswer === undefined) words.keep(questionId, next.response[0] ?? "");
  };
  const save = async ({ response, selfRating }: AnswerInput) => {
    setHeld(questionId);
    const fresh = await answerQuestion({ quizId, revision, questionId, response, selfRating });
    const saved = fresh?.questions.find(({ id }) => id === questionId)?.earlier;
    if (!fresh || !saved) return null;
    take(fresh);
    // The first answer counts. This one may be the second, or the first sent again after its reply got lost.
    const isOther = inOrder(saved.response) !== inOrder(response) || (selfRating !== undefined && selfRating !== saved.feedback.result);
    if (isOther) setOverruled((all) => [...all, questionId]);
    else words.drop(questionId);
    return { ...saved.feedback, response: saved.response };
  };
  const goOn = () => {
    flushSync(() => { setHeld(null); });
    (place.current ?? end.current)?.focus();
  };

  return (
    <div className="mx-auto max-w-[42rem]">
      <h1 dir="auto" className="text-3xl sm:text-4xl">{quiz.title}</h1>
      <h2 ref={place} tabIndex={-1} className="text-muted mt-3 outline-none">
        Question {questions.indexOf(question) + 1} of {questions.length}
      </h2>
      <div className="mt-6">
        <QuestionCard
          key={questionId}
          lessonId={question.lesson?.id ?? ""}
          question={question}
          state={state}
          onChange={change}
          onSave={save}
          onCompare={() => compareAnswer({ quizId, revision, questionId })}
          onLessonChanged={() => { setChanged(true); }}
          canAnswerAgain={false}
        />
      </div>
      <p role="status">
        {overruled.includes(questionId) && <span className="mt-4 block">You answered this on another screen before. That answer counts.</span>}
      </p>
      {state.feedback && (
        <>
          <AfterQuestion quizId={quizId} question={question} />
          <div className="mt-6">
            <PrimaryButton onClick={goOn}>{isLast ? "See how it went" : "Next question"}</PrimaryButton>
          </div>
        </>
      )}
      <div role="status">
        {hasChanged && (
          <div className="border-line mt-6 flex flex-wrap items-center gap-4 border-t py-3">
            <span>This quiz has changed.</span>
            <PrimaryButton isQuiet onClick={() => { window.location.reload(); }}>Open it again</PrimaryButton>
          </div>
        )}
      </div>
    </div>
  );
}

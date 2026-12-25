"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { PrimaryButton } from "@/ui";
import type { AnswerInput } from "../lessons/[id]/actions";
import { openQuestion, QuestionCard, type QuestionState } from "../lessons/[id]/question-card";
import { dropSavedDrafts, placeOf } from "../parked/drafts";
import { answerQuestion, compareAnswer, openQuiz, readQuiz } from "./actions";
import { AfterQuestion } from "./after-question";
import { LostWords } from "./lost-words";
import { QuizEnd } from "./quiz-end";
import type { QuizView } from "./quiz-view";
import { useKeptWords, useQuizWords } from "./use-quiz-words";

/** What was answered on any screen stays answered, whichever reply comes last. */
function newer(old: QuizView, fresh: QuizView): QuizView {
  if (old.revision !== fresh.revision) return old.revision > fresh.revision ? old : fresh;
  const known = new Map(old.questions.map(({ id, earlier }) => [id, earlier]));
  return { ...fresh, isOpened: old.isOpened || fresh.isOpened, questions: fresh.questions.map((one) => ({ ...one, earlier: one.earlier ?? known.get(one.id) ?? null })) };
}

interface Props {
  quiz: QuizView;
  /** All that can be opened, this one included. */
  known: readonly string[];
}

/** One question at a time, then how it went. It goes on where the learner was, on any device. */
export function QuizPlayer(props: Props) {
  const [{ quiz, from }, setShown] = useState({ quiz: props.quiz, from: props.quiz });
  if (from !== props.quiz) setShown({ quiz: newer(quiz, props.quiz), from: props.quiz });
  const take = (fresh: QuizView) => { setShown((now) => ({ ...now, quiz: newer(now.quiz, fresh) })); };
  const look = useLook(quiz, take);

  // A reply can get lost after the answer was saved. Its words are no longer only here then.
  useEffect(() => {
    for (const { id, kind, earlier } of quiz.questions) if (kind === "short" && earlier) dropSavedDrafts(placeOf.quiz(quiz.id, id), earlier.response[0] ?? "");
  }, [quiz]);

  /** The one the learner is at. It stays until they go on, also when it is answered. */
  const [heldId, setHeld] = useState<string | null>(null);
  const current = quiz.questions.find(({ id }) => id === heldId) ?? quiz.questions.find(({ earlier }) => !earlier);
  const withWords = quiz.questions.filter(({ id, kind, earlier }) => kind === "short" && (!current || !earlier || id === current.id));
  return (
    <div className="mx-auto max-w-[42rem]">
      <Questions key={quiz.revision} {...{ quiz, take, look, current, setHeld }} hasEarlier={props.known.some((id) => id !== quiz.id)} />
      <LostWords known={props.known} here={{ quizId: quiz.id, questionIds: withWords.map(({ id }) => id) }} />
    </div>
  );
}

/**
 * Opens the quiz, and sees what became of it whenever the learner comes back to the page: another tab or device
 * may have answered some meanwhile. Not with `router.refresh()`: when that fails, the browser loads the page
 * anew, and offline an error takes the place of the quiz. What fails here is only tried again the next time.
 */
function useLook({ id, isOpened, questions }: QuizView, take: (fresh: QuizView) => void): () => Promise<boolean> {
  const router = useRouter();
  const isFinished = questions.every(({ earlier }) => earlier);
  const looking = useRef<Promise<boolean> | null>(null);
  /** False when it did not get through. */
  const look = async () => {
    try {
      const fresh = await (isOpened ? readQuiz : openQuiz)({ quizId: id });
      if (fresh) take(fresh);
      // It was taken back, or its days are over.
      else router.replace("/quiz");
      return true;
    } catch {
      return false;
    }
  };
  const lookOnce = () => (looking.current ??= look().finally(() => { looking.current = null; }));
  const latest = useRef(lookOnce);
  useEffect(() => { latest.current = lookOnce; });

  useEffect(() => {
    if (!isOpened) void latest.current();
  }, [id, isOpened]);
  useEffect(() => {
    if (isFinished) return;
    const comeBack = () => { if (document.visibilityState === "visible") void latest.current(); };
    document.addEventListener("visibilitychange", comeBack);
    window.addEventListener("focus", comeBack);
    window.addEventListener("online", comeBack);
    return () => {
      document.removeEventListener("visibilitychange", comeBack);
      window.removeEventListener("focus", comeBack);
      window.removeEventListener("online", comeBack);
    };
  }, [isFinished]);
  return lookOnce;
}

const inOrder = (texts: readonly string[]) => JSON.stringify(texts.map((text) => text.trim()).sort());

interface QuestionsProps {
  quiz: QuizView;
  take: (fresh: QuizView) => void;
  look: () => Promise<boolean>;
  /** Undefined when every one is answered. */
  current: QuizView["questions"][number] | undefined;
  setHeld: Dispatch<SetStateAction<string | null>>;
  hasEarlier: boolean;
}

function Questions({ quiz, take, look, current: question, setHeld, hasEarlier }: QuestionsProps) {
  const { id: quizId, revision, questions } = quiz;
  const [states, setStates] = useState<Readonly<Record<string, QuestionState>>>({});
  /** Questions that had another answer when this page sent its own. */
  const [overruled, setOverruled] = useState<readonly string[]>([]);
  /** Set when an answer no longer fits the quiz. "failed": the new one could not be loaded yet. */
  const [change, setChange] = useState<"seen" | "failed" | null>(null);
  const words = useQuizWords(quizId);
  const place = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLHeadingElement>(null);

  const kept = useKeptWords(quizId, question?.id ?? "");
  if (!question) return <QuizEnd quiz={quiz} heading={end} hasEarlier={hasEarlier} />;

  const { id: questionId } = question;
  const state = states[questionId] ?? (question.kind === "short" && !question.earlier && kept ? { response: [kept] } : openQuestion(question));
  const isLast = questions.every(({ id, earlier }) => earlier ?? id === questionId);

  const update = (next: QuestionState) => {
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
  const openAgain = () => {
    void look().then((isDone) => {
      setChange(isDone ? null : "failed");
      if (isDone) place.current?.focus();
    });
  };
  const goOn = () => {
    flushSync(() => { setHeld(null); });
    (place.current ?? end.current)?.focus();
  };

  return (
    <>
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
          onChange={update}
          onSave={save}
          onCompare={() => compareAnswer({ quizId, revision, questionId })}
          onLessonChanged={() => { setChange("seen"); }}
          canAnswerAgain={false}
        />
      </div>
      <p role="status">
        {overruled.includes(questionId) && <span className="mt-4 block">You answered this before. That answer counts.</span>}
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
        {change && (
          <div className="border-line mt-6 flex flex-wrap items-center gap-4 border-t py-3">
            <span>This quiz has changed.{change === "failed" && " It could not be loaded just now."}</span>
            <PrimaryButton isQuiet onClick={openAgain}>Open it again</PrimaryButton>
          </div>
        )}
      </div>
    </>
  );
}

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { storable } from "@/text";
import { PrimaryButton } from "@/ui";
import { button, Options } from "../lessons/[id]/question-card";
import { useWords } from "../quiz/use-words";
import { giveAnswer } from "./actions";
import type { InterviewQuestionView, InterviewView } from "./interview-view";
import { useClock, useHiddenTime } from "./use-clock";

interface Props {
  interview: InterviewView;
  take: (fresh: InterviewView) => void;
  /** The current one. */
  question: InterviewQuestionView;
  /** Its words in this browser. */
  kept: string;
}

const quiet = "text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4";
interface Sent {
  questionId: string;
  response: string[] | null;
  isEnd: boolean;
}

/** One question at a time, with the time beside it. Nothing here says how an answer was. */
export function Asking({ interview, take, question, kept }: Props) {
  const { id: interviewId, questions, state } = interview;
  const { id: questionId, kind, prompt, options } = question;
  const router = useRouter();
  const [isHidden, setHidden] = useHiddenTime();
  const clock = useClock(interview, isHidden);
  const isUp = clock.moment === "up" || state === "left";
  const words = useWords("interview", interviewId, `mock interview of ${interview.day}`);
  const [picked, setPicked] = useState<{ questionId: string; options: string[] }>({ questionId, options: [] });
  /** What the field shows. The words stay in it also when this browser keeps nothing. */
  const [typed, setTyped] = useState<{ questionId: string; words: string } | null>(null);
  const [isWaiting, setWaiting] = useState(false);
  const [lastFailed, setFailed] = useState<Sent | null>(null);
  /** A reply that was lost says nothing about the next question. */
  const failed = lastFailed?.questionId === questionId ? lastFailed : null;
  const [isEnding, setEnding] = useState(false);
  const promptId = useId();
  const place = useRef<HTMLHeadingElement>(null);
  const endNow = useRef<HTMLButtonElement>(null);
  const end = useRef<HTMLButtonElement>(null);

  // The next question took the place of the one that was answered here or in another tab.
  const shown = useRef(questionId);
  useEffect(() => {
    if (shown.current === questionId) return;
    shown.current = questionId;
    place.current?.focus();
  }, [questionId]);

  const text = typed?.questionId === questionId ? typed.words : kept;
  const response = kind === "short" ? [text] : picked.questionId === questionId ? picked.options : [];
  const hasAnswer = response.some((one) => one.trim());
  const isLast = questions.filter(({ given }) => given === undefined).length === 1;

  const send = async (sent: Sent) => {
    if (isWaiting) return;
    setWaiting(true);
    setFailed(null);
    try {
      const fresh = await giveAnswer({ interviewId, ...sent });
      if (!fresh) {
        router.replace("/interview");
        return;
      }
      const given = fresh.questions.find(({ id }) => id === questionId)?.given;
      // Another answer may have been there first. Then these words stay in this browser, and the page says so.
      if (kind === "short" && given && given[0]?.trim() === storable(text).trim()) words.drop(questionId);
      setEnding(false);
      take(fresh);
    } catch {
      setFailed(sent);
    } finally {
      setWaiting(false);
    }
  };
  const answer = (isEnd = false) => send({ questionId, response: hasAnswer ? response : null, isEnd });

  return (
    <>
      <h1 className="text-3xl sm:text-4xl">Mock interview</h1>
      <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
        <h2 ref={place} tabIndex={-1} className="text-muted outline-none">
          Question {questions.indexOf(question) + 1} of {questions.length}
        </h2>
        {!isUp && (
          <p className="flex items-center gap-x-4">
            {!isHidden && <span className="text-muted">{clock.text}</span>}
            <button type="button" onClick={() => { setHidden(!isHidden); }} className={quiet}>{isHidden ? "Show the time" : "Hide the time"}</button>
          </p>
        )}
      </div>
      {isUp && (
        <p className="mt-1">
          {state === "left" ? "This interview has ended. You can still finish this answer." : "Time is up. Take the time you need to finish this answer."}
        </p>
      )}
      <p role="status" className="sr-only">{clock.said}</p>

      <section aria-labelledby={promptId} className="border-line mt-5 border-t pt-6">
        <h3 id={promptId} dir="auto" className="text-lg leading-snug font-semibold whitespace-pre-wrap">{prompt}</h3>
        {kind === "multiple" && <p className="text-muted mt-1">Pick all that fit.</p>}
        {kind === "short" ? (
          <textarea
            key={questionId}
            aria-labelledby={promptId}
            dir="auto"
            rows={6}
            maxLength={5000}
            readOnly={isWaiting}
            value={text}
            onChange={(event) => {
              setFailed(null);
              setTyped({ questionId, words: event.target.value });
              words.keep(questionId, event.target.value);
            }}
            className="bg-surface border-edge mt-4 block w-full rounded-lg border px-4 py-3"
          />
        ) : (
          <Options
            {...{ promptId, kind, options, response }}
            name={questionId}
            onPick={(next) => {
              if (isWaiting) return;
              setFailed(null);
              setPicked({ questionId, options: next });
            }}
          />
        )}
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          <PrimaryButton isOff={isWaiting || !hasAnswer} onClick={() => { if (hasAnswer) void answer(); }}>
            {failed?.response && !failed.isEnd ? "Try again" : isLast || isUp ? "Finish" : "Next question"}
          </PrimaryButton>
          {!hasAnswer && (
            <button type="button" aria-disabled={isWaiting} onClick={() => { void answer(); }} className={quiet}>
              {isUp ? "Finish without this one" : "Leave this one out"}
            </button>
          )}
        </div>
        <p role="status">{failed && !isWaiting && <span className="mt-4 block">That could not be saved. {hasAnswer ? "Your answer is still here." : "Try it again."}</span>}</p>
      </section>

      {!isUp && (
        <div className="border-line mt-10 border-t pt-4">
          {isEnding ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p className="w-full">End the interview now? {hasAnswer ? "This answer counts, and you compare what you have." : "You compare the answers you have."}</p>
              <button ref={endNow} type="button" aria-disabled={isWaiting} onClick={() => { void answer(true); }} className={button}>{failed?.isEnd ? "Try again" : "End it now"}</button>
              <button type="button" onClick={() => { setEnding(false); setFailed(null); requestAnimationFrame(() => { end.current?.focus(); }); }} className={quiet}>Go on with it</button>
            </div>
          ) : (
            <button ref={end} type="button" onClick={() => { setEnding(true); requestAnimationFrame(() => { endNow.current?.focus(); }); }} className={quiet}>End early</button>
          )}
        </div>
      )}
    </>
  );
}

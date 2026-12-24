"use client";

import { useEffect, useRef, useState } from "react";
import type { Handoff, ParkedQuestion } from "@/questions";
import { Prose } from "../lessons/[id]/prose";
import { answerQuestion, askQuestion, removeQuestion, rewordQuestion } from "./actions";
import { HandoffNote, openHandoff } from "./handoff-note";
import { longestAnswer, longestQuestion } from "./limits";
import { QuestionField } from "./question-field";
import type { Draft } from "./use-draft";

export const isAnswered = ({ ownAnswer, answer }: ParkedQuestion) => ownAnswer !== null || answer !== null;

interface Props {
  question: ParkedQuestion;
  askName: string | null;
  /** When it was asked a moment ago. */
  handoff?: Handoff | undefined;
  /** Gives null when it was removed. */
  onChange: (question: ParkedQuestion | null) => void;
  /** Gets everything that is on its way to the server. */
  onSend: (sent: Promise<unknown>) => void;
  draft: Draft;
}

const action = "border-edge hover:border-focus bg-paper min-h-11 cursor-pointer rounded-lg border px-4 transition-colors aria-disabled:opacity-60";

/** A parked question with its answers, and what the learner can do with it. */
export function ParkedCard({ question, askName, handoff: asked, onChange, onSend, draft }: Props) {
  const [mode, setMode] = useState<"read" | "reword" | "answer" | "remove">("read");
  const [handoff, setHandoff] = useState(asked);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { id, quote, ownAnswer, answer } = question;
  const isOpen = !isAnswered(question);

  // The field or button that had the focus is gone after a change of mode.
  const box = useRef<HTMLElement>(null);
  const wasRead = useRef(true);
  useEffect(() => {
    if (mode === "read" && !wasRead.current) box.current?.focus({ preventScroll: true });
    if (mode === "remove") box.current?.querySelector<HTMLElement>("[data-keep]")?.focus({ preventScroll: true });
    wasRead.current = mode === "read";
  }, [mode]);

  const send = <T,>(sent: Promise<T>): Promise<T> => {
    onSend(sent);
    return sent;
  };
  const leave = () => { setMode("read"); };
  /** Does one thing at a time, and says when it fails. */
  const act = async (what: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      if (!(await what())) setFailure("This question has changed on another screen. Open this page again.");
    } catch {
      setFailure("That did not work. Try again.");
    }
    setBusy(false);
  };
  const ask = () =>
    act(async () => {
      const next = await askQuestion({ id });
      if (!next) return false;
      setHandoff(next);
      openHandoff(next);
      return true;
    });
  const remove = () =>
    act(async () => {
      const isRemoved = await send(removeQuestion({ id }));
      if (isRemoved) onChange(null);
      return isRemoved;
    });

  return (
    <article ref={box} tabIndex={-1} aria-label={isOpen ? "Open question" : "Answered question"} className="grid min-w-0 grid-cols-1 gap-3 outline-none wrap-anywhere">
      {mode === "reword" ? (
        <QuestionField
          label="Your question"
          saved={question.question}
          longest={longestQuestion}
          saveLabel="Save"
          draft={draft}
          onLeave={leave}
          onSave={async (words) => {
            const isSaved = await send(rewordQuestion({ id, question: words }));
            if (!isSaved) return false;
            // What was typed in for the chat has the old words.
            setHandoff(undefined);
            onChange({ ...question, question: words });
            setMode("read");
            return true;
          }}
        />
      ) : (
        <p dir="auto" className="font-medium whitespace-pre-wrap">{question.question}</p>
      )}
      {quote && <blockquote dir="auto" className="text-muted border-line line-clamp-3 border-s-2 ps-3">{quote}</blockquote>}
      {answer && (
        <div className="border-line grid grid-cols-1 gap-2 border-t pt-3">
          <p className="text-muted text-sm">Answer</p>
          <Prose html={answer.html} />
          {answer.sources.length > 0 && (
            <div>
              <p className="text-muted text-sm">Sources</p>
              <ul>
                {answer.sources.map(({ title, url }, index) => (
                  <li key={index} dir="auto">
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-2 underline underline-offset-4">{title}</a>
                    ) : (
                      <span className="inline-block py-2">{title}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {mode === "answer" ? (
        <QuestionField
          label="Your answer"
          saved={ownAnswer ?? ""}
          longest={longestAnswer}
          saveLabel="Save answer"
          isLong
          draft={draft}
          onLeave={leave}
          onSave={async (words) => {
            const isSaved = await send(answerQuestion({ id, answer: words }));
            if (!isSaved) return false;
            setHandoff(undefined);
            onChange({ ...question, ownAnswer: words });
            setMode("read");
            return true;
          }}
        />
      ) : (
        ownAnswer !== null && (
          <div className="border-line grid grid-cols-1 gap-1 border-t pt-3">
            <p className="text-muted text-sm">Your answer</p>
            <p dir="auto" className="whitespace-pre-wrap">{ownAnswer}</p>
          </div>
        )
      )}
      {mode === "read" && handoff && askName && <HandoffNote handoff={handoff} name={askName} />}
      {mode === "read" && (isOpen || ownAnswer !== null) && (
        <div className="flex flex-wrap gap-2">
          {isOpen && askName && !handoff && (
            <button type="button" aria-disabled={busy} onClick={() => void ask()} className={action}>Ask on {askName}</button>
          )}
          <button type="button" onClick={() => { setMode("answer"); }} className={action}>{isOpen ? "Answer it myself" : "Change my answer"}</button>
          {isOpen && <button type="button" onClick={() => { setMode("reword"); }} className={action}>Edit</button>}
          {isOpen && <button type="button" onClick={() => { setMode("remove"); }} className={action}>Remove</button>}
        </div>
      )}
      {mode === "remove" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-2">Remove this question?</span>
          <button type="button" aria-disabled={busy} onClick={() => void remove()} className={action}>Yes, remove it</button>
          <button type="button" data-keep onClick={() => { setMode("read"); }} className={action}>Keep it</button>
        </div>
      )}
      <p role="alert" className="text-boundary empty:hidden">{failure}</p>
    </article>
  );
}

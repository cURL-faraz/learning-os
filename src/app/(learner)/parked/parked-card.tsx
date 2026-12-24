"use client";

import { useEffect, useRef, useState } from "react";
import type { Handoff, ParkedQuestion } from "@/questions";
import { Prose } from "../lessons/[id]/prose";
import { answerQuestion, askQuestion, removeQuestion, rewordQuestion, type Saved } from "./actions";
import { dropDraftsOf, placeOf, useDrafts } from "./drafts";
import { HandoffNote, openHandoff } from "./handoff-note";
import { longestAnswer, longestQuestion } from "./limits";
import { QuestionField, type Outcome } from "./question-field";

export const isAnswered = ({ ownAnswer, answer }: ParkedQuestion) => ownAnswer !== null || answer !== null;

interface Props {
  question: ParkedQuestion;
  askName: string | null;
  /** When it was asked a moment ago. */
  handoff?: Handoff | undefined;
  /** Gets what is new about it, or null when it was removed. Other changes may have come in between. */
  onChange: (change: Partial<ParkedQuestion> | null) => void;
  /** Gets everything that is on its way to the server. */
  onSend: (sent: Promise<unknown>) => void;
  /** Gets what to say when saving fails after the card is gone. */
  onLateFailure?: ((text: string) => void) | undefined;
  /** In the box over a lesson, which has a Close of its own below its cards. */
  isInBox?: boolean;
  /** Closes the box from the card, right after "Ask". */
  onClose?: (() => void) | undefined;
}

const action = "border-edge hover:border-focus bg-paper min-h-11 cursor-pointer rounded-lg border px-4 transition-colors aria-disabled:opacity-60";

/** A parked question with its answers, and what the learner can do with it. */
export function ParkedCard({ question, askName, handoff: asked, onChange, onSend, onLateFailure, isInBox = false, onClose }: Props) {
  const { id, quote, ownAnswer, answer } = question;
  const isOpen = !isAnswered(question);
  const drafts = useDrafts();
  const hasDraft = (place: string) => drafts.some((draft) => draft.place === place);
  const kept = { reword: hasDraft(placeOf.reword(id)), answer: hasDraft(placeOf.answer(id)) };
  // A field with words that are not saved opens by itself, once. From then on only the learner closes it,
  // also when it is empty for a moment.
  const [fields, setFields] = useState<{ reword?: boolean; answer?: boolean }>({});
  const opened = { ...(kept.reword && { reword: true }), ...(kept.answer && { answer: true }), ...fields };
  if (Object.keys(opened).length > Object.keys(fields).length) setFields(opened);
  const { reword: isRewording = false, answer: isAnswering = false } = opened;
  /** The one the learner opened a moment ago. One that opened by itself leaves the focus where it is. */
  const [wanted, setWanted] = useState<"reword" | "answer" | null>(null);
  const [isRemoving, setRemoving] = useState(false);
  const [handoff, setHandoff] = useState(asked);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  // The field or button that had the focus is gone.
  const box = useRef<HTMLElement>(null);
  const backToCard = () => { box.current?.focus({ preventScroll: true }); };
  const openField = (name: "reword" | "answer", isShown: boolean) => {
    setWanted(isShown ? name : null);
    setFields((all) => ({ ...all, [name]: isShown }));
    if (!isShown) backToCard();
  };
  useEffect(() => {
    if (isRemoving) box.current?.querySelector<HTMLElement>("[data-keep]")?.focus({ preventScroll: true });
  }, [isRemoving]);

  const send = <T,>(sent: Promise<T>): Promise<T> => {
    onSend(sent);
    return sent;
  };
  /** Takes over what another screen made of it. The field keeps the learner's words. */
  const settle = (saved: Saved, field: "reword" | "answer", words: Partial<ParkedQuestion>): Outcome => {
    if (saved.isSaved) {
      // What was typed in for the chat has the old words.
      setHandoff(undefined);
      onChange(words);
      openField(field, false);
      return { kind: "saved" };
    }
    // The field stays open, whatever became of the question.
    setFields((all) => ({ ...all, [field]: true }));
    const { now } = saved;
    if (!now) return { kind: "changed", now: null };
    onChange(now);
    if (field === "answer") return { kind: "changed", now: now.ownAnswer };
    return { kind: "changed", now: isAnswered(now) ? null : now.question };
  };
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);
  const failLate = (what: string) => {
    const text = `Your ${what} could not be saved. Its words are kept with the question.`;
    if (isHere.current) setFailure(text);
    else onLateFailure?.(text);
  };
  /** Does one thing at a time, and says when it fails. */
  const act = async (what: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      if (!(await what())) setFailure("This question was answered or removed on another screen. Open this page again.");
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
      if (isRemoved) {
        dropDraftsOf(id);
        onChange(null);
      }
      return isRemoved;
    });

  return (
    <article ref={box} tabIndex={-1} aria-label={isOpen ? "Open question" : "Answered question"} className="grid min-w-0 grid-cols-1 gap-3 outline-none wrap-anywhere">
      {isRewording ? (
        <QuestionField
          label="Your question"
          place={placeOf.reword(id)}
          saved={question.question}
          longest={longestQuestion}
          saveLabel="Save"
          takesFocus={wanted === "reword"}
          onLeave={() => { openField("reword", false); }}
          onLateFailure={() => { failLate("new wording"); }}
          onSave={async (words, { seen }) => settle(await send(rewordQuestion({ id, question: words, seen: seen ?? "" })), "reword", { question: words })}
        />
      ) : (
        <p dir="auto" className={`font-medium whitespace-pre-wrap ${handoff ? "line-clamp-2" : ""}`}>{question.question}</p>
      )}
      {quote && !handoff && <blockquote dir="auto" className="text-muted border-line line-clamp-3 border-s-2 ps-3">{quote}</blockquote>}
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
      {isAnswering ? (
        <QuestionField
          label="Your answer"
          place={placeOf.answer(id)}
          saved={ownAnswer}
          longest={longestAnswer}
          saveLabel="Save answer"
          isLong
          takesFocus={wanted === "answer"}
          onLeave={() => { openField("answer", false); }}
          onLateFailure={() => { failLate("answer"); }}
          onSave={async (words, { seen }) => settle(await send(answerQuestion({ id, answer: words, seen })), "answer", { ownAnswer: words })}
        />
      ) : (
        ownAnswer !== null && (
          <div className="border-line grid grid-cols-1 gap-1 border-t pt-3">
            <p className="text-muted text-sm">Your answer</p>
            <p dir="auto" className="whitespace-pre-wrap">{ownAnswer}</p>
          </div>
        )
      )}
      {handoff && askName && (
        <HandoffNote
          handoff={handoff}
          name={askName}
          onDone={
            isInBox
              ? onClose
              : () => {
                  setHandoff(undefined);
                  backToCard();
                }
          }
        />
      )}
      {!handoff && !isRewording && !isAnswering && !isRemoving && (isOpen || ownAnswer !== null || kept.answer) && (
        <div className="flex flex-wrap gap-2">
          {isOpen && askName && (
            <button type="button" aria-disabled={busy} onClick={() => void ask()} className={action}>Ask on {askName}</button>
          )}
          <button type="button" onClick={() => { openField("answer", true); }} className={action}>{kept.answer ? "Go on with your answer" : ownAnswer === null ? "Answer it myself" : "Change my answer"}</button>
          {isOpen && <button type="button" onClick={() => { openField("reword", true); }} className={action}>{kept.reword ? "Go on with your edit" : "Edit"}</button>}
          {isOpen && <button type="button" onClick={() => { setRemoving(true); }} className={action}>Remove</button>}
        </div>
      )}
      {isRemoving && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="me-2">Remove this question?</span>
          <button type="button" aria-disabled={busy} onClick={() => void remove()} className={action}>Yes, remove it</button>
          <button type="button" data-keep onClick={() => { setRemoving(false); backToCard(); }} className={action}>Keep it</button>
        </div>
      )}
      <p role="alert" className="text-boundary empty:hidden">{failure}</p>
    </article>
  );
}

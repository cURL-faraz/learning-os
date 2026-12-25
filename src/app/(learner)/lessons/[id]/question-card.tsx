"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { resultNames } from "@/words";
import { showModelAnswer, type AnswerInput } from "./actions";
import type { Feedback, QuestionView } from "./lesson-view";

/** How far the learner is with one question. The lesson keeps it, so it is still there after moving on. */
export interface QuestionState {
  response: string[];
  /** Set once the model answer is shown, while the learner has not rated themselves. */
  modelAnswer?: string;
  feedback?: Feedback;
}

export const openQuestion = ({ earlier }: QuestionView): QuestionState => earlier ?? { response: [] };

interface Props {
  lessonId: string;
  question: QuestionView;
  state: QuestionState;
  onChange: (state: QuestionState) => void;
  /**
   * Saves the answer and gives the feedback on it, or null when the lesson was edited. With a `response` when
   * another answer was there first, and the feedback is on that one.
   */
  onSave: (answer: AnswerInput) => Promise<(Feedback & { response?: string[] }) | null>;
  /** Gives the model answer of a short question, or null like `onSave`. Without it, the question is one of the lesson. */
  onCompare?: () => Promise<string | null>;
  /** A quiz asks only once. */
  canAnswerAgain?: boolean;
  /** The answer was given before and stays as it is. Now it is only compared. */
  isFixed?: boolean;
  /** The lesson was edited, and this question can no longer be answered as it is here. */
  onLessonChanged: () => void;
}

export const ratings = resultNames;
export const button =
  "border-edge hover:border-focus aria-disabled:border-line aria-disabled:text-muted min-h-12 cursor-pointer rounded-lg border px-5 font-medium transition-colors aria-disabled:cursor-default";

export function QuestionCard({ lessonId, question, state, onChange, onSave, onCompare, onLessonChanged, canAnswerAgain = true, isFixed = false }: Props) {
  const { id: questionId, kind, prompt, options } = question;
  const { response, modelAnswer, feedback } = state;
  const [isWaiting, setWaiting] = useState(false);
  const [failure, setFailure] = useState<{ text: string; tryAgain: () => void } | null>(null);
  const below = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const promptId = useId();
  const canAnswer = !isWaiting && response.some((text) => text.trim());

  /** Asks the server, then shows what it gave. The pressed button goes away, so the focus moves on. */
  async function ask<T>(request: () => Promise<T | null>, next: (answer: T) => QuestionState, ifItFails: NonNullable<typeof failure>) {
    if (!canAnswer) return;
    setWaiting(true);
    try {
      const answer = await request();
      if (answer === null) {
        onLessonChanged();
        return;
      }
      flushSync(() => {
        setFailure(null);
        onChange(next(answer));
      });
      below.current?.focus();
    } catch {
      setFailure(ifItFails);
    } finally {
      setWaiting(false);
    }
  }
  function save(selfRating?: Feedback["result"]) {
    const answer = { lessonId, questionId, response, ...(selfRating && { selfRating }) };
    void ask(
      () => onSave(answer),
      ({ response: first, ...given }) => ({ response: first ?? response, feedback: given }),
      { text: "Your answer could not be saved.", tryAgain: () => { save(selfRating); } },
    );
  }
  function compare() {
    void ask(
      () => (onCompare ? onCompare() : showModelAnswer({ lessonId, questionId })),
      (answer) => ({ response, modelAnswer: answer }),
      { text: "The model answer could not be loaded.", tryAgain: compare },
    );
  }
  function startAgain() {
    flushSync(() => { onChange({ response: [] }); });
    card.current?.querySelector<HTMLElement>("input, textarea")?.focus();
  }

  return (
    <section ref={card} aria-labelledby={promptId} className="border-line border-t pt-6">
      <h3 id={promptId} dir="auto" className="text-lg leading-snug font-semibold whitespace-pre-wrap">{prompt}</h3>
      {kind === "multiple" && <p className="text-muted mt-1">Pick all that fit.</p>}

      {kind === "short" ? (
        feedback || modelAnswer !== undefined || isFixed ? (
          <Labelled label="Your answer">{response[0]}</Labelled>
        ) : (
          <textarea
            aria-labelledby={promptId}
            dir="auto"
            rows={3}
            maxLength={5000}
            readOnly={isWaiting}
            value={response[0] ?? ""}
            onChange={(event) => {
              setFailure(null);
              onChange({ response: [event.target.value] });
            }}
            className="bg-surface border-edge mt-4 block w-full rounded-lg border px-4 py-3"
          />
        )
      ) : (
        <Options
          {...{ promptId, kind, options, response, feedback, isFixed }}
          name={questionId}
          onPick={(picked) => {
            if (isWaiting) return;
            setFailure(null);
            onChange({ response: picked });
          }}
        />
      )}

      {!feedback && modelAnswer === undefined && (
        <button
          type="button"
          aria-disabled={!canAnswer}
          onClick={() => {
            if (kind === "short") compare();
            else save();
          }}
          className={`${button} mt-4`}
        >
          {failure ? "Try again" : kind === "short" || isFixed ? "Compare" : "Check"}
        </button>
      )}

      <div ref={below} tabIndex={-1} className="outline-none">
        {!feedback && modelAnswer !== undefined && (
          <>
            <Labelled label="A model answer">{modelAnswer}</Labelled>
            <p className="mt-5 font-medium">How close was yours?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(["got-it", "partly", "not-yet"] as const).map((rating) => (
                <button key={rating} type="button" aria-disabled={isWaiting} onClick={() => { save(rating); }} className={button}>
                  {ratings[rating]}
                </button>
              ))}
            </div>
          </>
        )}
        {feedback && (
          <>
            {kind === "short" && <Labelled label="A model answer">{feedback.answer[0]}</Labelled>}
            <p className="mt-5 font-semibold">
              {kind === "short"
                ? `You said: ${ratings[feedback.result].toLowerCase()}`
                : feedback.result === "got-it" ? "That’s right" : "Not quite"}
            </p>
            <p dir="auto" className="mt-1 whitespace-pre-wrap">{feedback.explanation}</p>
            {canAnswerAgain && (
              <button
                type="button"
                onClick={startAgain}
                className="text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4"
              >
                Answer again
              </button>
            )}
          </>
        )}
      </div>
      <p role="status">{failure && !isWaiting && <span className="mt-4 block">{failure.text}</span>}</p>
      {failure && modelAnswer !== undefined && (
        <button type="button" aria-disabled={isWaiting} onClick={failure.tryAgain} className={`${button} mt-3`}>Try again</button>
      )}
    </section>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-4">
      <p className="text-muted">{label}</p>
      <p dir="auto" className="mt-1 break-words whitespace-pre-wrap">{children}</p>
    </div>
  );
}

interface OptionsProps {
  promptId: string;
  name: string;
  kind: "single" | "multiple";
  options: string[];
  response: string[];
  feedback?: Feedback | undefined;
  isFixed?: boolean;
  onPick: (response: string[]) => void;
}

export function Options({ promptId, name, kind, options, response, feedback, isFixed = false, onPick }: OptionsProps) {
  const pick = (option: string, isPicked: boolean) => {
    if (kind === "single") onPick([option]);
    else onPick(isPicked ? [...response, option] : response.filter((other) => other !== option));
  };
  return (
    <div role={kind === "single" ? "radiogroup" : "group"} aria-labelledby={promptId} className="mt-4 grid gap-2">
      {options.map((option) => {
        const isPicked = response.includes(option);
        const isRight = feedback?.answer.includes(option);
        const note = isRight ? (isPicked ? "Your pick, right" : "Right answer") : isPicked ? "Your pick" : "";
        return (
          <label
            key={option}
            className={`bg-surface flex min-h-12 items-center gap-3 rounded-lg border px-4 py-2.5 ${isRight ? "border-result" : "border-line"} ${feedback || isFixed ? "" : "hover:border-focus has-checked:border-focus cursor-pointer"}`}
          >
            <input
              type={kind === "single" ? "radio" : "checkbox"}
              name={name}
              checked={isPicked}
              disabled={isFixed || feedback !== undefined}
              onChange={(event) => { pick(option, event.target.checked); }}
              className="accent-focus size-5 shrink-0"
            />
            <span dir="auto" className="min-w-0 flex-1 break-words whitespace-pre-wrap">{option}</span>
            {feedback && note && <span className={`shrink-0 text-sm ${isRight ? "text-result" : "text-muted"}`}>{note}</span>}
          </label>
        );
      })}
    </div>
  );
}

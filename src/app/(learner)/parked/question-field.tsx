"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PrimaryButton } from "@/ui";
import { inDigits } from "@/words";
import type { Draft } from "./use-draft";

interface Props {
  label: string;
  /** What is saved now. */
  saved?: string;
  /** What was typed in before, and not saved. */
  start?: string;
  longest: number;
  /** On the button that saves. */
  saveLabel: string;
  /** Who can be asked, for the second button. */
  askName?: string | null;
  /** More than a line or two, so Enter starts a new line. */
  isLong?: boolean;
  /** Gives false when the question is gone or was answered elsewhere. */
  onSave: (words: string, isAsked: boolean) => Promise<boolean>;
  onLeave: (words: string) => void;
  draft: Draft;
}

/** A small field for a question or an answer. What is typed in stays until it is saved. */
export function QuestionField({ label, saved = "", start = saved, longest, saveLabel, askName, isLong = false, onSave, onLeave, draft }: Props) {
  const [words, setWords] = useState(start);
  const [state, setState] = useState<"open" | "saving" | "failed" | "gone">("open");
  /** Which button was pressed last. */
  const [isAsked, setAsked] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const note = useId();
  const { setDraft } = draft;
  const length = words.trim().length;
  const isTooLong = length > longest;

  const sending = useRef<Promise<boolean> | null>(null);
  const send = async (asks: boolean) => {
    setState("saving");
    setAsked(asks);
    try {
      const isSaved = await onSave(words.trim(), asks);
      if (isSaved) setDraft(note, null);
      else setState("gone");
      return isSaved;
    } catch {
      setState("failed");
      return false;
    }
  };
  const submit = (asks: boolean): Promise<boolean> => {
    if (!length || isTooLong) {
      field.current?.focus({ preventScroll: true });
      return Promise.resolve(false);
    }
    sending.current ??= send(asks).finally(() => { sending.current = null; });
    return sending.current;
  };

  const latest = useRef(submit);
  useEffect(() => { latest.current = submit; });
  useEffect(() => {
    setDraft(note, words.trim() && words !== saved ? () => latest.current(false) : null);
  }, [setDraft, note, words, saved]);
  // At the end of what is there already.
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(start.length, start.length);
  }, [start]);

  const leave = () => {
    setDraft(note, null);
    onLeave(words);
  };
  const hasFailed = state === "failed";
  const onKeyDown = (event: KeyboardEvent) => {
    // With Persian or Chinese input the first Enter may only accept a word.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      leave();
    } else if (event.key === "Enter" && !event.shiftKey && (!isLong || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (!event.repeat) void submit(hasFailed && isAsked);
    }
  };
  const failure = isTooLong
    ? `Too long: ${inDigits(length)} of ${inDigits(longest)} characters.`
    : hasFailed
      ? "This could not be saved. Your words are still here."
      : state === "gone"
        ? "This question was answered or removed on another screen. Copy your words, then open this page again."
        : "";
  return (
    <form
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(hasFailed && isAsked);
      }}
      className="grid grid-cols-1 gap-3"
    >
      <label className="grid grid-cols-1 gap-2">
        <span className="font-medium">{label}</span>
        <textarea
          ref={field}
          dir="auto"
          rows={isLong ? 4 : 2}
          value={words}
          readOnly={state === "saving"}
          aria-describedby={note}
          aria-invalid={isTooLong || undefined}
          enterKeyHint={isLong ? "enter" : "done"}
          onChange={({ target }) => { setWords(target.value); }}
          className="bg-paper border-edge max-h-48 w-full resize-none rounded-lg border px-3 py-2 field-sizing-content"
        />
      </label>
      <p id={note} role="alert" className="text-boundary empty:hidden">{failure}</p>
      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton isOff={state === "saving"}>{state === "saving" ? "Saving…" : hasFailed ? "Try again" : saveLabel}</PrimaryButton>
        {askName && !hasFailed && (
          <PrimaryButton isQuiet isOff={state === "saving"} onClick={() => void submit(true)}>Ask on {askName}</PrimaryButton>
        )}
        <button type="button" onClick={leave} className="hover:text-focus min-h-12 min-w-11 cursor-pointer rounded px-3 transition-colors">
          Cancel
        </button>
      </div>
    </form>
  );
}

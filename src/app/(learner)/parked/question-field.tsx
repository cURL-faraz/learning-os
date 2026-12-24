"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { PrimaryButton } from "@/ui";
import { inDigits } from "@/words";
import { dropDraft, findDraft, keepDraft, noteSent, renewDraft, type About, type Known } from "./drafts";

/** What goes with the words when they are saved. */
export interface Sending {
  /** What was saved when the learner began to write. */
  seen: string | null;
  isAsked: boolean;
  /** Of the draft. Trying again sends the same one. */
  id: string;
  /** What was sent under this id before. Its reply may have got lost. */
  sent: string | undefined;
}

/** `changed`: somebody else, or the learner in another tab, was faster. `now` is what is saved there, or null when it can no longer be written. `taken`: the id has other words by now, so these need another one. */
export type Outcome = { kind: "saved" } | { kind: "taken" } | { kind: "changed"; now: string | null };

interface Props {
  label: string;
  /** Under which its draft is kept. */
  place: string;
  /** One draft of that place, when it has more. */
  draftId?: string | undefined;
  about?: About;
  /** What is saved now. */
  saved?: string | null;
  longest: number;
  /** On the button that saves. */
  saveLabel: string;
  /** Who can be asked, for the second button. */
  askName?: string | null;
  /** More than a line or two, so Enter starts a new line. */
  isLong?: boolean;
  /** The learner opened it just now. */
  takesFocus?: boolean;
  onSave: (words: string, sending: Sending) => Promise<Outcome>;
  /** `isKept`: with words that are not saved, which stay kept. */
  onLeave: (isKept: boolean) => void;
  /** Saving failed after the learner left the field, so it cannot say so itself. The words stay kept. */
  onLateFailure: () => void;
}

/** A small field for a question or an answer. What is typed in is kept until it is saved or thrown away. */
export function QuestionField({ label, place, draftId, about, saved = null, longest, saveLabel, askName, isLong = false, takesFocus = true, onSave, onLeave, onLateFailure }: Props) {
  const [start] = useState(() => findDraft(place, draftId));
  const [words, setWords] = useState(start?.words ?? saved ?? "");
  const [seen, setSeen] = useState(start ? start.seen : saved);
  const [state, setState] = useState<"open" | "saving" | "failed" | "changed" | "gone">("open");
  /** Which button was pressed last. */
  const [isAsked, setAsked] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const known = useRef<Known>(start ?? null);
  const note = useId();
  const length = words.trim().length;
  const isTooLong = length > longest;
  const isTyped = words.trim() !== "" && words !== (seen ?? "");

  const write = (next: string) => {
    setWords(next);
    if (next.trim() && next !== (seen ?? "")) {
      known.current = keepDraft(known.current, { place, words: next, seen, ...(about && { about }) });
    } else {
      dropDraft(known.current);
      // It stays the same draft for the next letter.
      known.current &&= { ...known.current, words: "" };
    }
  };

  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => { isHere.current = false; };
  }, []);
  const isSending = useRef(false);
  const submit = async (asks: boolean) => {
    if (isSending.current) return;
    if (!length || isTooLong) {
      field.current?.focus({ preventScroll: true });
      return;
    }
    isSending.current = true;
    setState("saving");
    setAsked(asks);
    try {
      const send = () => {
        const { id, sent } = known.current ?? { id: crypto.randomUUID() };
        if (about && known.current) known.current = noteSent(known.current, words.trim());
        return onSave(words.trim(), { seen, isAsked: asks, id, sent });
      };
      let outcome = await send();
      if (outcome.kind === "taken" && known.current) {
        known.current = renewDraft(known.current);
        outcome = await send();
      }
      if (outcome.kind === "taken") throw new Error("The question could not be parked.");
      if (outcome.kind === "saved") dropDraft(known.current);
      else {
        setState(outcome.now === null ? "gone" : "changed");
        // The learner sees it now, so saving once more is their choice.
        if (outcome.now !== null) setSeen(outcome.now);
        if (!isHere.current) onLateFailure();
      }
    } catch {
      setState("failed");
      if (!isHere.current) onLateFailure();
    }
    isSending.current = false;
  };
  // At the end of what is there already.
  useEffect(() => {
    if (!takesFocus || !field.current) return;
    field.current.focus({ preventScroll: true });
    field.current.setSelectionRange(field.current.value.length, field.current.value.length);
  }, [takesFocus]);

  const discard = () => {
    dropDraft(known.current);
    known.current = null;
    onLeave(false);
  };
  const hasFailed = state === "failed";
  const onKeyDown = (event: KeyboardEvent) => {
    // With Persian or Chinese input the first Enter may only accept a word.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onLeave(isTyped);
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
        ? "This question was answered or removed on another screen, so this cannot be saved. Your words are still here."
        : state === "changed"
          ? "This was changed on another screen. Saving now puts your words in place of these:"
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
          data-typed={isTyped || undefined}
          readOnly={state === "saving"}
          aria-describedby={note}
          aria-invalid={isTooLong || undefined}
          enterKeyHint={isLong ? "enter" : "done"}
          onChange={({ target }) => { write(target.value); }}
          className="bg-paper border-edge max-h-48 w-full resize-none rounded-lg border px-3 py-2 field-sizing-content"
        />
      </label>
      <p id={note} role="alert" className="text-boundary empty:hidden">{failure}</p>
      {state === "changed" && <blockquote dir="auto" className="border-line border-s-2 ps-3 whitespace-pre-wrap">{seen}</blockquote>}
      <div className="flex flex-wrap items-center gap-2">
        <PrimaryButton isOff={state === "saving"}>{state === "saving" ? "Saving…" : hasFailed ? "Try again" : saveLabel}</PrimaryButton>
        {askName && !hasFailed && (
          <PrimaryButton isQuiet isOff={state === "saving"} onClick={() => void submit(true)}>Ask on {askName}</PrimaryButton>
        )}
        <button type="button" onClick={() => { onLeave(isTyped); }} className={small}>{isTyped ? "Later" : "Cancel"}</button>
        {isTyped && <button type="button" onClick={discard} className={small}>Discard</button>}
      </div>
    </form>
  );
}

const small = "hover:text-focus min-h-11 min-w-11 cursor-pointer rounded px-2 transition-colors";

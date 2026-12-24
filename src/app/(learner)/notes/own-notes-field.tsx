"use client";

import { useId, useRef, type Ref } from "react";
import { inDigits } from "@/words";
import { longestNotes } from "./limits";
import type { OwnNotesState } from "./use-own-notes";

const action = "border-edge hover:border-focus bg-paper min-h-11 cursor-pointer rounded-lg border px-4 transition-colors";

/** Where the learner writes their own notes. It saves by itself and says so. */
export function OwnNotesField({ notes, ref }: { notes: OwnNotesState; ref?: Ref<HTMLTextAreaElement> }) {
  const { text, state, other, origin, hasSaved, write, save, settle } = notes;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone after it.
  const goBack = () => box.current?.querySelector("textarea")?.focus({ preventScroll: true });
  return (
    <div ref={box} className="grid grid-cols-1 gap-2">
      <label htmlFor={id} className="font-medium">Your notes on this lesson</label>
      <textarea
        ref={ref}
        id={id}
        dir="auto"
        rows={6}
        value={text}
        aria-describedby={`${id}-state`}
        aria-invalid={state === "too-long" || undefined}
        onChange={({ target }) => { write(target.value); }}
        onBlur={() => void save()}
        className="bg-surface border-edge max-h-[60dvh] min-h-40 w-full resize-none rounded-lg border px-3 py-2 field-sizing-content focus-visible:-outline-offset-2"
      />
      <p id={`${id}-state`} className="text-muted text-sm">
        {state === "saving" ? "Saving…" : state === "saved" ? (hasSaved ? "Saved." : "Saves by itself. You can use Markdown.") : "Not saved."}
      </p>
      <div role="status" className="grid grid-cols-1 gap-3 empty:hidden">
        {state === "failed" && (
          <>
            <p>Your notes could not be saved. Your words are still here.</p>
            <div>
              <button type="button" onClick={() => { void save(); goBack(); }} className={action}>Try again</button>
            </div>
          </>
        )}
        {state === "too-long" && <p>Too long to save: {inDigits(text.length)} of {inDigits(longestNotes)} characters.</p>}
        {other !== null && (
          <>
            <p>{origin === "earlier" ? "You also wrote this earlier, and it was not saved:" : "These notes were also changed in another tab or on another device:"}</p>
            <blockquote dir="auto" tabIndex={0} aria-label="The other notes" className="border-edge max-h-48 overflow-y-auto border-s-2 ps-3 wrap-anywhere whitespace-pre-wrap">
              {other || "(empty)"}
            </blockquote>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { settle("both"); goBack(); }} className={action}>Keep both</button>
              <button type="button" onClick={() => { settle("mine"); goBack(); }} className={action}>{origin === "earlier" ? "Keep only the latest" : "Keep only mine"}</button>
              <button type="button" onClick={() => { settle("other"); goBack(); }} className={action}>{origin === "earlier" ? "Keep only the earlier" : "Keep only the other"}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

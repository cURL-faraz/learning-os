"use client";

import { startTransition, useEffect, useRef, useState, useTransition } from "react";
import type { OwnNotes as SavedNotes } from "@/notes";
import { Prose } from "../../lessons/[id]/prose";
import { showFresh } from "../../show-fresh";
import { OwnNotesField } from "../own-notes-field";
import { useOwnNotes } from "../use-own-notes";

const action = "border-edge hover:border-focus bg-paper min-h-11 cursor-pointer rounded-lg border px-4 transition-colors aria-disabled:opacity-60";

/** The learner's own notes on the cheat sheet: to read, until they choose to write. */
export function OwnNotes({ lessonId, saved, html }: { lessonId: string; saved: SavedNotes; /** The saved text, safe to show. */ html: string }) {
  const [isWriting, setWriting] = useState(false);
  const kept = useOwnNotes(lessonId, saved);
  // Once the learner is in the field, only they close it.
  const notes: typeof kept = {
    ...kept,
    write: (text) => { setWriting(true); kept.write(text); },
    settle: (choice) => { setWriting(true); kept.settle(choice); },
  };
  const [isClosing, startClosing] = useTransition();
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasWriting = useRef(false);
  // What a reload brought back is not on the page the server made.
  const isOpen = isWriting || notes.state !== "saved" || notes.other !== null;
  // Words from a draft, another tab or the lesson, which the page does not have yet.
  const isOld = !isOpen && notes.text !== saved.text;
  useEffect(() => { if (isOld) void showFresh(); }, [isOld, notes.text]);

  useEffect(() => {
    const area = field.current;
    // In a field that was open already, the learner has put the cursor where they want it.
    if (isWriting) {
      if (area && area !== document.activeElement) {
        area.focus();
        area.setSelectionRange(area.value.length, area.value.length);
        area.scrollTop = area.scrollHeight;
        area.scrollIntoView({ block: "nearest" });
      }
    } else if (wasWriting.current) opener.current?.focus();
    wasWriting.current = isWriting;
  }, [isWriting]);

  const close = async () => {
    if (isClosing || !(await notes.save())) return;
    // Both at once, so that the old text never shows in between.
    startClosing(async () => {
      await showFresh();
      startTransition(() => { setWriting(false); });
    });
  };

  if (!isOpen) {
    return (
      <div className="grid grid-cols-1 gap-4">
        {isOld ? <p dir="auto" className="whitespace-pre-wrap">{notes.text}</p> : html && <Prose html={html} />}
        <div className="print:hidden">
          <button ref={opener} type="button" onClick={() => { setWriting(true); }} className={action}>{notes.text.trim() ? "Edit" : "Write a note"}</button>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="grid grid-cols-1 gap-4 print:hidden">
        <OwnNotesField notes={notes} ref={field} />
        {/* First the choice between two texts. */}
        {notes.other === null && (
          <div>
            <button type="button" aria-disabled={isClosing} onClick={() => void close()} className={action}>Done</button>
          </div>
        )}
      </div>
      {/* A field would cut a long text on paper. */}
      <p dir="auto" className="hidden whitespace-pre-wrap wrap-anywhere print:block">{notes.text}</p>
    </>
  );
}

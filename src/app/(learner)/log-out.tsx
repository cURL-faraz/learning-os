"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { count } from "@/words";
import { saveAllNotes } from "./notes/keepers";
import { askedIn, notesLessonOf, readWaiting, type Draft } from "./parked/drafts";
import { forgetSavedWords } from "./quiz/saved-words";

const button = "border-edge hover:border-focus bg-paper min-h-11 cursor-pointer rounded-lg border px-4 transition-colors";
const link = "inline-flex min-h-11 items-center underline underline-offset-4";

/** Logs out at once, or asks first when words that are only in this browser would go with it. */
export function LogOut({ action }: { action: () => Promise<never> }) {
  const [waiting, setWaiting] = useState<readonly Draft[] | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const isChecking = useRef(false);
  /** Nothing waits any more, so the next submit goes through. */
  const isSure = useRef(false);

  useEffect(() => {
    if (!waiting) return;
    dialog.current?.showModal();
    stay.current?.focus();
  }, [waiting]);

  const check = async (form: HTMLFormElement) => {
    if (isChecking.current) return;
    isChecking.current = true;
    // Words from a moment ago may only need their save, and others may be saved without this browser knowing.
    await Promise.all([saveAllNotes(), forgetSavedWords()]);
    isChecking.current = false;
    const left = readWaiting();
    if (left.length) setWaiting(left);
    else {
      isSure.current = true;
      form.requestSubmit();
    }
  };
  const close = () => { dialog.current?.close(); };

  const notes = [...new Set(waiting?.flatMap((draft) => notesLessonOf(draft) ?? []))];
  /** The quizzes and interviews, by their address. */
  const asked = [...new Map(waiting?.flatMap((draft) => {
    const at = askedIn(draft);
    return at ? [[`/${at.kind}/${at.id}`, draft.from ?? at.kind] as const] : [];
  }))];
  const hasQuestions = waiting?.some((draft) => notesLessonOf(draft) === undefined && askedIn(draft) === undefined);
  const isOne = waiting?.length === 1;
  return (
    <>
      <form
        action={action}
        onSubmit={(event) => {
          if (isSure.current || !readWaiting().length) {
            isSure.current = false;
            return;
          }
          event.preventDefault();
          void check(event.currentTarget);
        }}
      >
        <button type="submit" className="text-muted hover:text-ink min-h-11 cursor-pointer rounded px-1 transition-colors">
          Log out
        </button>
      </form>
      {waiting && (
        <dialog
          ref={dialog}
          aria-labelledby="log-out-title"
          aria-describedby="log-out-text"
          onClose={() => { setWaiting(null); }}
          className="bg-surface text-ink border-line backdrop:bg-paper/75 m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border p-5"
        >
          <h2 id="log-out-title" className="text-xl font-semibold">Log out?</h2>
          <p id="log-out-text" className="mt-2">
            {count(waiting.length, "text")} you typed in {isOne ? "is" : "are"} not saved. Logging out deletes {isOne ? "it" : "them"} from this browser.
          </p>
          <div className="mt-2 flex flex-wrap gap-x-6">
            {hasQuestions && <Link href="/review" onClick={close} className={link}>See your words</Link>}
            {asked.map(([address, name]) => (
              <Link key={address} href={address} onClick={close} className={link}>
                {asked.length > 1 ? `See your ${name}` : address.startsWith("/quiz") ? "See your quiz" : "See your mock interview"}
              </Link>
            ))}
            {notes.map((lessonId) => (
              <Link key={lessonId} href={`/notes/${lessonId}#own-notes`} onClick={close} className={link}>
                {notes.length > 1 ? `See your notes on ${lessonId}` : "See your notes"}
              </Link>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button ref={stay} type="button" onClick={close} className={button}>Stay</button>
            <form action={action}>
              <button type="submit" className={button}>Log out and delete {isOne ? "it" : "them"}</button>
            </form>
          </div>
        </dialog>
      )}
    </>
  );
}

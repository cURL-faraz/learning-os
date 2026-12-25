"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useUnsavedNotes } from "./notes/use-own-notes";
import { useDrafts } from "./parked/drafts";

interface Props {
  /** What is on Review, or null when the server knows of nothing. */
  toReview: string | null;
  /** About how long that takes, if there is something to say. */
  time: string | null;
  /** The done lessons, if there are any. */
  children: ReactNode;
}

/** What to come back to on Today. Words that were typed in and not saved are only in this browser. */
export function Again({ toReview, time, children }: Props) {
  const hasKept = useDrafts().length > 0;
  const text = toReview ?? (hasKept ? "Words you have not saved yet" : null);
  const unsaved = useUnsavedNotes();
  if (text === null && unsaved === null && !children) return null;
  return (
    <div className="border-line mt-12 grid gap-x-12 gap-y-8 border-t pt-8 md:grid-cols-2">
      {(text !== null || unsaved !== null) && (
        <section aria-labelledby="to-review">
          <h2 id="to-review" className="text-lg font-semibold">To review</h2>
          {text !== null && (
            <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
              <span>
                {text}
                {time !== null && <span className="text-muted block text-base">{time}</span>}
              </span>
              <Link href="/review" className="inline-flex min-h-11 items-center underline underline-offset-4">Go to Review</Link>
            </div>
          )}
          {unsaved !== null && (
            <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
              <span>Notes you have not saved yet</span>
              <Link href={`/notes/${unsaved}#own-notes`} className="inline-flex min-h-11 items-center underline underline-offset-4">See your notes</Link>
            </div>
          )}
        </section>
      )}
      {children}
    </div>
  );
}

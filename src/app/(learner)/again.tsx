"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useDrafts } from "./parked/drafts";

interface Props {
  /** What is on Review, or null when the server knows of nothing. */
  toReview: string | null;
  /** The done lessons, if there are any. */
  children: ReactNode;
}

/** What to come back to on Today. Words that were typed in and not saved are only in this browser. */
export function Again({ toReview, children }: Props) {
  const hasKept = useDrafts().length > 0;
  const text = toReview ?? (hasKept ? "Words you have not saved yet" : null);
  if (text === null && !children) return null;
  return (
    <div className="border-line mt-12 grid gap-x-12 gap-y-8 border-t pt-8 md:grid-cols-2">
      {text !== null && (
        <section aria-labelledby="to-review">
          <h2 id="to-review" className="text-lg font-semibold">To review</h2>
          <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
            <span>{text}</span>
            <Link href="/review" className="inline-flex min-h-11 items-center underline underline-offset-4">Go to Review</Link>
          </div>
        </section>
      )}
      {children}
    </div>
  );
}

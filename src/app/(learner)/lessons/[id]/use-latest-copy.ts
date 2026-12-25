"use client";

import { useEffect, useRef, useState } from "react";
import { showFresh } from "../../show-fresh";
import type { LessonView } from "./lesson-view";

interface Left {
  /** The step that was shown last. */
  step: number;
  /** Settles once everything the learner did there is saved or has failed. */
  saved: () => Promise<unknown>;
}

/**
 * The lessons that were left, by the very copy that the browser keeps. It drops that copy only when
 * the reply to `showFresh` is there. Going back sooner brings it out again, with the step it once started at.
 */
const left = new WeakMap<LessonView, Left>();

export const noteLeft = (copy: LessonView, how: Left) => { left.set(copy, how); };

/**
 * Whether this copy of the lesson can be opened. One that was left already waits for a newer one: opened, it
 * would show an old step and save that as the learner's place. When none gets through, it can be opened after
 * all, at the step that was left, which is then given as `leftAt`.
 */
export function useLatestCopy(copy: LessonView): { isOpen: boolean; leftAt?: number } {
  const [old] = useState(() => left.get(copy));
  const [answer, setAnswer] = useState<"none" | "failed" | { newerThan: LessonView }>("none");
  const shown = useRef(copy);
  useEffect(() => { shown.current = copy; }, [copy]);

  useEffect(() => {
    if (!old) return;
    let isHere = true;
    const isGone = () => !isHere;
    void (async () => {
      await old.saved();
      if (isGone()) return;
      const isFresh = await showFresh();
      // The new copy comes right after the reply. One that is here by now may be from before the last save.
      if (!isGone()) setAnswer(isFresh ? { newerThan: shown.current } : "failed");
    })();
    return () => { isHere = false; };
  }, [old]);

  if (!old) return { isOpen: true };
  if (answer === "failed") return { isOpen: true, leftAt: old.step };
  return { isOpen: answer !== "none" && answer.newerThan !== copy };
}

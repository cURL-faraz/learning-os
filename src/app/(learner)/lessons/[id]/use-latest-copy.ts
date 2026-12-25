"use client";

import { useEffect, useRef, useState } from "react";
import { showFresh } from "../../show-fresh";
import type { LessonView } from "./lesson-view";

/** How long a copy that was left waits for a newer one, in milliseconds. */
const longestWait = 5000;

export interface Left {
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
 * would show an old step and save that as the learner's place. When none comes, because the request fails or
 * something takes too long, it is opened after all, and `left` says how it was left. From then on it stays.
 */
export function useLatestCopy(copy: LessonView): { isOpen: boolean; left?: Left } {
  const [old] = useState(() => left.get(copy));
  const [answer, setAnswer] = useState<"none" | "no copy" | { newerThan: LessonView }>("none");
  const shown = useRef(copy);
  useEffect(() => { shown.current = copy; }, [copy]);
  const isOpen = !old || answer === "no copy" || (answer !== "none" && answer.newerThan !== copy);

  // Ends as soon as the lesson is open, so an answer that comes later changes nothing.
  useEffect(() => {
    if (!old || isOpen) return;
    let isWaiting = true;
    const isOver = () => !isWaiting;
    const timer = setTimeout(() => { setAnswer("no copy"); }, longestWait);
    void (async () => {
      await old.saved();
      if (isOver()) return;
      const isFresh = await showFresh();
      // The new copy comes right after the reply. One that is here by now may be from before the last save.
      if (!isOver()) setAnswer(isFresh ? { newerThan: shown.current } : "no copy");
    })();
    return () => {
      isWaiting = false;
      clearTimeout(timer);
    };
  }, [old, isOpen]);

  return { isOpen, ...(old && answer === "no copy" && { left: old }) };
}

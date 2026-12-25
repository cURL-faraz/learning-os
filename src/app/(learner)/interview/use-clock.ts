import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { InterviewView } from "./interview-view";
import { describeLeft, momentOf, type Moment } from "./time-left";

interface Clock {
  text: string;
  moment: Moment;
  /** The words of this moment, for a screen reader. They stay as they were said, so that each is heard once. */
  said: string;
  saidFor: Moment | null;
}

/**
 * The time left, by the server's clock. It is worked out anew each second from what time it is, so it is right after the
 * computer slept, and nothing on the page changes before the words do. Who hides the time hears only when it is up.
 */
export function useClock({ endsAt, now, minutes }: InterviewView, isHidden: boolean): Clock {
  const [clock, setClock] = useState<Clock>(() => ({ text: describeLeft(endsAt - now), moment: momentOf(endsAt - now, minutes), said: "", saidFor: null }));
  const isQuiet = useRef(isHidden);
  useEffect(() => { isQuiet.current = isHidden; });
  useEffect(() => {
    const ahead = now - Date.now();
    const update = () => {
      const left = endsAt - (Date.now() + ahead);
      const [text, moment] = [describeLeft(left), momentOf(left, minutes)];
      setClock((old) => {
        if (old.text === text && old.saidFor === moment) return old;
        const isNew = old.saidFor !== moment;
        const said = !isNew ? old.said : isQuiet.current && moment !== "up" ? "" : moment === "up" ? "Time is up. You can finish this answer." : `${text}.`;
        return { text, moment, said, saidFor: moment };
      });
    };
    const timer = setInterval(update, 1000);
    // Timers of a page in the background can be late.
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [endsAt, now, minutes]);
  return clock;
}

const KEY = "interview-time";
const listeners = new Set<() => void>();
/** For a browser that keeps nothing. */
let isHiddenHere = false;
const read = () => {
  try {
    return localStorage.getItem(KEY) === "hidden";
  } catch {
    return isHiddenHere;
  }
};
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Whether the learner wants to see the time. This browser remembers it. */
export function useHiddenTime(): [boolean, (isHidden: boolean) => void] {
  const isHidden = useSyncExternalStore(listen, read, () => false);
  const set = (next: boolean) => {
    isHiddenHere = next;
    try {
      if (next) localStorage.setItem(KEY, "hidden");
      else localStorage.removeItem(KEY);
    } catch {
      // Then it holds as long as the page.
    }
    for (const listener of listeners) listener();
  };
  return [isHidden, set];
}

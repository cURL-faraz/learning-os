"use client";

import { useEffect } from "react";
import type { StudyKind } from "@/studytime";
import { createActiveTime, LOOK_EVERY } from "./active-time";

/** One for the open page, so that a minute can begin on one screen and end on the next. */
const time = createActiveTime();

const acts = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

/** Counts study time while its page is open. A page puts it in with its kind, and it shows nothing. */
export function StudyTimer({ kind }: { kind: StudyKind }) {
  useEffect(() => {
    const act = () => { time.act(performance.now()); };
    const look = () => {
      if (time.look(performance.now(), document.visibilityState === "visible")) tell(kind);
    };
    // Opening it is something the learner did.
    act();
    look();
    const timer = window.setInterval(look, LOOK_EVERY);
    document.addEventListener("visibilitychange", look);
    for (const name of acts) window.addEventListener(name, act, { capture: true, passive: true });
    return () => {
      look();
      time.leave();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      for (const name of acts) window.removeEventListener(name, act, { capture: true });
    };
  }, [kind]);
  return null;
}

/** One small message for each full minute. A lost one is not sent again: it is better to miss a minute than to add one. */
function tell(kind: StudyKind) {
  const body = JSON.stringify({ id: crypto.randomUUID(), kind });
  fetch("/api/study-time", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

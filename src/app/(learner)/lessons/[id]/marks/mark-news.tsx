"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import type { Parked } from "../parked/use-parked";
import type { Marks } from "./use-marks";

const readingTime = 10_000;
const button = "text-focus min-h-11 shrink-0 cursor-pointer rounded px-2 font-medium underline underline-offset-4";

/** What just happened to a mark, with the way back. It floats above the bar, so nothing moves for it. */
export function MarkNews({ marks, parked }: { marks: Marks; parked: Parked }) {
  const { news, isUnsaved } = marks;
  const box = useRef<HTMLDivElement>(null);

  const clear = useEffectEvent(() => { marks.clearNews(); });
  useEffect(() => {
    if (!news) return;
    // Not while the learner is at it.
    const timer = window.setInterval(() => {
      if (!box.current?.matches(":hover, :focus-within")) clear();
    }, readingTime);
    return () => { window.clearInterval(timer); };
  }, [news]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const isUndo = (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z";
    if (!isUndo || !news?.before || (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable], [role=textbox]"))) return;
    event.preventDefault();
    marks.undo();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => { onKey(event); };
    window.addEventListener("keydown", listen);
    return () => { window.removeEventListener("keydown", listen); };
  }, []);

  return (
    <div ref={box} aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-full grid justify-items-center gap-2 pb-2">
      {isUnsaved && (
        <div className="bg-surface border-boundary pointer-events-auto flex items-center gap-3 rounded-xl border py-1 pr-2 pl-4 shadow-lg">
          <span>Your marks could not be saved.</span>
          <button type="button" onClick={() => void marks.tryAgain()} className={button}>Try again</button>
        </div>
      )}
      {news && (
        <div className="bg-surface border-edge pointer-events-auto flex min-h-13 items-center gap-3 rounded-xl border py-1 pr-2 pl-4 shadow-lg">
          <span>{news.text}</span>
          {news.about && (
            <button
              type="button"
              onClick={() => {
                if (news.about) parked.open(news.about);
                marks.clearNews();
              }}
              className={button}
            >
              Park a question
            </button>
          )}
          {news.before && <button type="button" onClick={marks.undo} className={button}>Undo</button>}
        </div>
      )}
    </div>
  );
}

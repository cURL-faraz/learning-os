"use client";

import { useRef } from "react";
import { useFormStatus } from "react-dom";
import type { TimeChoice as Minutes } from "@/progress";
import { slabFaces } from "@/ui";
import { pickTime } from "./actions";

/** The choices come from the server, as the progress module cannot run in the browser. */
export function TimeQuestion({ choices }: { choices: readonly Minutes[] }) {
  return (
    <form action={pickTime} className="mt-8 grid grid-cols-2 gap-3 sm:mt-10 sm:gap-4 md:grid-cols-4">
      {choices.map((minutes, index) => (
        <BigChoice key={minutes} minutes={minutes} height={index + 1} />
      ))}
    </form>
  );
}

function BigChoice({ minutes, height }: { minutes: Minutes; height: number }) {
  const { pending, data } = useFormStatus();
  const isPicked = pending && data.get("minutes") === String(minutes);
  return (
    <button
      type="submit"
      name="minutes"
      value={minutes}
      aria-disabled={pending}
      className={`group bg-surface hover:border-focus grid cursor-pointer justify-items-center rounded-2xl border px-4 pt-5 pb-5 transition-colors sm:pt-8 ${isPicked ? "border-focus" : "border-edge"}`}
    >
      <TimeStack height={height} />
      <span className="mt-3 text-4xl font-semibold tracking-tight">{minutes}</span>
      <span className="text-muted">minutes</span>
    </button>
  );
}

const [UNIT, SIDE, THICK] = [44, 1, 0.24];

/** More time is a taller stack. */
function TimeStack({ height }: { height: number }) {
  return (
    <svg viewBox="-42 -58 84 106" className="h-24 w-auto sm:h-28" aria-hidden="true">
      {Array.from({ length: height }, (_, index) => {
        const { top, left, right } = slabFaces({ x: 0, y: 0, side: SIDE, height: THICK, unit: UNIT });
        return (
          <g key={index} transform={`translate(0 ${-index * 14})`} className="fill-focus">
            <polygon points={top} className="stroke-surface" strokeWidth="1" />
            <polygon points={left} className="opacity-70" />
            <polygon points={right} className="opacity-45" />
          </g>
        );
      })}
    </svg>
  );
}

/** One quiet line under the session. Opening it offers the same four choices. */
export function ChangeTime({ choices, minutes }: { choices: readonly Minutes[]; minutes: Minutes }) {
  const details = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={details} className="mt-10">
      <summary className="text-muted hover:text-ink flex min-h-11 w-fit cursor-pointer list-none items-center gap-x-2 rounded [&::-webkit-details-marker]:hidden">
        You have {minutes} minutes today.<span className="underline underline-offset-4">Change time</span>
      </summary>
      <form
        action={async (form) => {
          await pickTime(form);
          if (details.current) details.current.open = false;
        }}
        className="mt-2 flex flex-wrap gap-2"
      >
        {choices.map((choice) => (
          <button
            key={choice}
            type="submit"
            name="minutes"
            value={choice}
            aria-pressed={choice === minutes}
            className="border-edge hover:border-focus aria-pressed:bg-line min-h-11 cursor-pointer rounded-lg border px-4 transition-colors"
          >
            {choice} min
          </button>
        ))}
      </form>
    </details>
  );
}

"use client";

import { count } from "@/words";
import { useStart } from "../quiz/start-button";
import { startInterview } from "./actions";

/** One press starts it. The clock runs from the moment the server made it. */
export function StartChoices({ questions }: { questions: Record<10 | 20, number> }) {
  const { start, state } = useStart(startInterview);
  return (
    <>
      <div className="mt-5 grid max-w-[36rem] grid-cols-2 gap-3 sm:gap-4">
        {([10, 20] as const).map((minutes) => (
          <button
            key={minutes}
            type="button"
            aria-disabled={state === "waiting"}
            onClick={() => { void start(minutes); }}
            className="bg-surface border-edge hover:border-focus grid cursor-pointer justify-items-center rounded-2xl border px-4 py-6 transition-colors aria-disabled:cursor-default sm:py-8"
          >
            <span className="text-4xl font-semibold tracking-tight">{minutes}</span>
            <span>minutes</span>
            <span className="text-muted mt-2">{count(questions[minutes], "question")}</span>
          </button>
        ))}
      </div>
      <p role="status" className="mt-4 empty:hidden">{state === "failed" && "That did not get through. Try it again."}</p>
    </>
  );
}

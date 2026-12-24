import { useState } from "react";
import type { Results, SavedAttempt } from "@/attempts";
import { count } from "@/words";
import { CodeLines } from "./code-lines";
import { QuietButton } from "./quiet-button";
import { Mark, RunDetails, RunSummary } from "./run-results";
import type { Run } from "./runner";

interface Props {
  attempts: readonly SavedAttempt[];
  hasMore: boolean;
  /** Whether the attempts saved earlier are here. */
  loading: "loading" | "failed" | "loaded";
  onTryAgain: () => void;
  onUse: (code: string) => void;
  timeLimitMs: number;
}

/** Every run so far, newest first. One opens in its place in the list. */
export function AttemptsTab({ attempts, hasMore, loading, onTryAgain, onUse, timeLimitMs }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <div aria-live="polite" className="text-muted empty:sr-only">
        {loading === "loading" && !attempts.length && <p>Getting your attempts…</p>}
        {loading === "failed" && <p>Your earlier attempts could not be loaded.</p>}
        {loading === "loaded" && !attempts.length && <p>No attempts yet. Each time you run the tests, the result and your code are kept here.</p>}
      </div>
      {loading === "failed" && <div><QuietButton onClick={onTryAgain}>Try again</QuietButton></div>}
      {attempts.length > 0 && (
        <ul className="-mt-3 grid grid-cols-1">
          {attempts.map((attempt) => (
            <li key={attempt.id} className="border-line border-b">
              <AttemptRow attempt={attempt} onUse={onUse} timeLimitMs={timeLimitMs} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && <p className="text-muted text-sm">Only your latest attempts are shown.</p>}
    </div>
  );
}

function AttemptRow({ attempt, onUse, timeLimitMs }: { attempt: SavedAttempt } & Pick<Props, "onUse" | "timeLimitMs">) {
  const { passed, attemptedAt, code, results } = attempt;
  const [isOpen, setIsOpen] = useState(false);
  const canRead = results !== null && results !== "unreadable";
  return (
    <details className="group" onToggle={({ currentTarget }) => { setIsOpen(currentTarget.open); }}>
      <summary className="hover:text-focus flex min-h-12 cursor-pointer list-none items-start gap-3 py-2.5 transition-colors [&::-webkit-details-marker]:hidden">
        <span className={passed ? "text-result" : "text-muted"}><Mark passed={passed} /></span>
        <span className="flex min-w-0 grow flex-wrap justify-between gap-x-3">
          <span>
            <span className="font-medium">{passed ? "Passed" : "Failed"}</span>
            {canRead && <span className="text-muted"> · {passedOf(results)}</span>}
          </span>{" "}
          <time dateTime={attemptedAt.toISOString()} className="text-muted">
            {attemptedAt.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
          </time>
        </span>
        <svg viewBox="0 0 12 12" aria-hidden="true" className="mt-2 size-3 shrink-0 fill-none stroke-current stroke-2 transition-transform group-open:rotate-90">
          <path d="M4 2l4 4-4 4" />
        </svg>
      </summary>
      {isOpen && (
        <div className="grid grid-cols-1 gap-4 pt-2 pb-5">
          {code === null ? (
            <p className="text-muted">
              {results ? "The code of this attempt was too long to save." : "The code of this attempt was not saved. It is from before the app kept code."}
            </p>
          ) : (
            <>
              <div><QuietButton onClick={() => { onUse(code); }}>Use this code</QuietButton></div>
              <CodeLines code={code} />
            </>
          )}
          {results === "unreadable" && <p className="text-muted">The results of this attempt could not be read.</p>}
          {canRead && <ResultsOf results={results} passed={passed} timeLimitMs={timeLimitMs} />}
        </div>
      )}
    </details>
  );
}

const passedOf = ({ tests }: Results) => `${tests.filter(({ result }) => result?.passed).length} of ${count(tests.length, "test")}`;

function ResultsOf({ results, passed, timeLimitMs }: { results: Results; passed: boolean; timeLimitMs: number }) {
  const names = results.tests.map(({ name }) => name);
  const run: Run = {
    passed,
    ending: results.ending,
    tests: results.tests.map(({ result }) => result && { ...result, detail: null }),
    lastStarted: results.lastStarted,
    problem: results.problem && { ...results.problem, message: results.problem.message ?? "", detail: null },
    durationMs: 0,
    output: "",
    isOutputCut: false,
  };
  return (
    <>
      <div><RunSummary run={run} names={names} timeLimitMs={timeLimitMs} /></div>
      <RunDetails run={run} names={names} />
    </>
  );
}

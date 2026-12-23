import type { Problem } from "./events";
import type { Run } from "./runner";

interface Props {
  run: Run;
  names: readonly string[];
  timeLimitMs: number;
}

interface NextFix extends Problem {
  /** The test it belongs to; none if the code did not load. */
  test: string | null;
}

/** The one thing to fix now: what stopped the code from loading, or else the first failed test. */
export function nextFix({ problem, tests }: Run, names: readonly string[]): NextFix | null {
  if (problem) return { ...problem, test: null };
  const index = tests.findIndex((test) => test?.passed === false);
  const result = tests[index];
  return result ? { ...result, message: result.message ?? "This test did not pass.", test: names[index] ?? null } : null;
}

/** What happened, in a line or two. The panel puts it in a live region, so it is also read out. */
export function RunSummary({ run, names, timeLimitMs }: Props) {
  const passed = run.tests.filter((test) => test?.passed).length;
  const during = run.lastStarted === null ? undefined : names[run.lastStarted];
  switch (run.ending) {
    case "stopped":
      return <Summary title="Stopped" text="Change your code, or run the tests again." />;
    case "time-limit":
      return (
        <Summary
          title={`Still running after ${Math.round(timeLimitMs / 1000)} seconds, so it was stopped`}
          text={`${during ? `It was busy with the test “${during}”. ` : ""}Look for a loop that never ends: what should make it stop?`}
        />
      );
    case "crashed":
      return (
        <Summary
          title="Python stopped working during this run"
          text="That happens when code needs too much memory or prints without end. The next run starts fresh."
        />
      );
    case "finished": {
      if (run.passed) {
        return (
          <h3 className="text-result flex items-center gap-2 text-xl font-semibold">
            <Mark passed />
            {names.length === 1 ? "The test passes" : `All ${names.length} tests pass`}
          </h3>
        );
      }
      const fix = nextFix(run, names);
      return (
        <>
          <h3 className="text-xl font-semibold">
            {run.problem ? "The tests could not start yet" : `${passed} of ${names.length} tests pass`}
          </h3>
          {fix && (
            <div className="border-loop mt-4 border-l-4 pl-4">
              <p className="text-muted">{fix.test ? "Fix this one first" : "Fix this first"}</p>
              {fix.test && <p className="font-medium">{fix.test}</p>}
              <p className="mt-1 break-words whitespace-pre-wrap">{fix.message}</p>
              {fix.line && (
                <p className="text-muted mt-1">
                  {fix.line.is === "failed" ? "It stopped" : "Your function returned"} on line {fix.line.number}.
                </p>
              )}
            </div>
          )}
        </>
      );
    }
  }
}

function Summary({ title, text }: { title: string; text: string }) {
  return (
    <>
      <h3 className="text-xl font-semibold">{title}</h3>
      <p className="mt-1">{text}</p>
    </>
  );
}

/** Everything behind the summary: each test, what was printed, and Python's own message, folded. */
export function RunDetails({ run, names }: Omit<Props, "timeLimitMs">) {
  const fix = run.ending === "finished" ? nextFix(run, names) : null;
  return (
    <div className="grid grid-cols-1 gap-4">
      {!run.problem && names.length > 1 && run.ending !== "stopped" && (
        <ul className="grid gap-2" aria-label="Tests">
          {names.map((name, index) => {
            const result = run.tests[index];
            const state = result?.passed ? "passes" : result ? "not yet" : index === run.lastStarted ? "did not finish" : "did not run";
            return (
              <li key={index} className="flex items-start gap-3">
                <span className={result?.passed ? "text-result" : "text-muted"}>
                  <Mark passed={result?.passed ?? false} />
                </span>
                <span>
                  {name}
                  <span className="text-muted"> · {state}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {run.output && (
        <div>
          <h3 className="text-muted">Printed by your code</h3>
          <pre tabIndex={0} aria-label="Printed by your code" role="region" className={`${codeBlock} mt-1 max-h-56`}>
            {run.output}
          </pre>
          {run.isOutputCut && <p className="text-muted mt-1">There was more. Only the first part is shown.</p>}
        </div>
      )}
      {fix?.detail && (
        <details>
          <summary className="text-muted hover:text-ink flex min-h-11 w-fit cursor-pointer items-center gap-2 underline decoration-dotted underline-offset-4">
            Python’s full message
          </summary>
          <pre tabIndex={0} aria-label="Python’s full message" role="region" className={`${codeBlock} max-h-72`}>
            {fix.detail}
          </pre>
        </details>
      )}
    </div>
  );
}

export const codeBlock = "border-line bg-surface overflow-auto rounded-lg border p-3 font-mono text-sm leading-relaxed";

function Mark({ passed }: { passed: boolean }) {
  return (
    <svg viewBox="0 0 20 20" className="mt-1 size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" strokeDasharray={passed ? undefined : "3 3.7"} />
      {passed && <path d="M6.6 10.3l2.3 2.3 4.5-4.9" />}
    </svg>
  );
}

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { PrimaryButton } from "@/ui";
import type { Call } from "./calls";
import { CodeLines } from "./code-lines";
import { QuietButton } from "./quiet-button";
import type { Loading, RecordedTrace, Runner } from "./runner";
import { functionName, longerValue, sayStep, variableName, type TraceStep, type Variable } from "./trace";

interface Props {
  /** "the solution" or "your code". */
  whose: string;
  code: string;
  calls: readonly Call[];
  getRunner: () => Runner | null;
  loading: Loading | null;
  timeLimitMs: number;
  onClose: () => void;
}

/**
 * Walks one run line by line. It fills the screen, so that the code, what just happened, the variables
 * and the controls are always seen together, on any screen, and nothing else asks for attention.
 */
export function StepThrough({ whose, code, calls, getRunner, loading, timeLimitMs, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  /** The list of calls, once the learner has used it. When this opens, the browser puts the focus there by itself. */
  const choosing = useRef<HTMLSelectElement>(null);
  const [chosen, setChosen] = useState(0);
  const [isStarted, setIsStarted] = useState(false);
  const [trace, setTrace] = useState<RecordedTrace | "failed" | null>(null);
  const [at, setAt] = useState(0);
  const [titleId, callId, sliderId] = [useId(), useId(), useId()];
  const call = calls[chosen]?.code ?? "";
  /** Told apart from a new recording by the effect below. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    const ending = new AbortController();
    const { signal } = ending;
    const recording = getRunner()?.trace(code, call, signal, () => { setIsStarted(true); });
    recording?.then(
      (recorded) => {
        if (!signal.aborted) setTrace(recorded);
      },
      () => {
        if (!signal.aborted) setTrace("failed");
      },
    );
    return () => { ending.abort(); };
  }, [code, call, getRunner, round]);

  const steps = trace === null || trace === "failed" ? [] : trace.steps;
  const step = steps[at];
  const hasSteps = steps.length > 0;
  useEffect(() => {
    // A learner who is choosing a call goes on choosing.
    if (hasSteps && document.activeElement !== choosing.current) next.current?.focus();
  }, [hasSteps]);

  function record(index: number) {
    setChosen(index);
    setRound((before) => before + 1);
    setTrace(null);
    setIsStarted(false);
    setAt(0);
  }
  const goTo = (target: number) => { setAt(Math.max(0, Math.min(steps.length - 1, target))); };

  function onKeyDown(event: KeyboardEvent) {
    // The lesson behind this has keys of its own.
    event.stopPropagation();
    if (!hasSteps || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // The slider and the list of calls have the same keys by themselves.
    if (event.target instanceof Element && event.target.closest("input, select")) return;
    const targets: Partial<Record<string, number>> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: steps.length - 1 };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    goTo(target);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={onKeyDown}
      className="bg-paper text-ink m-0 h-dvh max-h-none w-full max-w-none"
    >
      <div className="mx-auto flex h-full max-w-[80rem] flex-col gap-3 px-4 pt-2 pb-3 sm:px-8 sm:pt-4 sm:pb-5">
        <header className="flex flex-wrap items-center gap-x-6">
          <h2 id={titleId} className="min-w-0 grow text-lg font-semibold sm:text-xl">Step through {whose}</h2>
          <div className="order-last flex w-full min-w-0 items-center gap-2 sm:order-none sm:w-auto sm:max-w-[26rem]">
            <label htmlFor={callId} className="text-muted shrink-0">Run</label>
            <select
              id={callId}
              value={chosen}
              onChange={({ currentTarget }) => { choosing.current = currentTarget; record(Number(currentTarget.value)); }}
              className="border-edge bg-surface min-h-11 w-full min-w-0 cursor-pointer truncate rounded-lg border px-3 font-mono text-sm"
            >
              {calls.map(({ label }, index) => <option key={index} value={index}>{label}</option>)}
            </select>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} className="text-muted hover:text-ink -mr-2 min-h-11 cursor-pointer px-2">
            Close
          </button>
        </header>

        <div className="grid min-h-0 grow grid-cols-1 grid-rows-[minmax(0,1.1fr)_auto_minmax(0,1fr)] gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
          <CodeInView code={code} current={step?.lines} />
          {/* The height is kept, so nothing below moves from step to step. */}
          <div role="status" className="border-focus flex min-h-[4.75rem] flex-col justify-center border-l-4 pl-4 lg:min-h-[6.5rem]">
            {step ? (
              <>
                <p className="text-muted text-sm">
                  Line {step.lines[0]}{isLast(at, steps) && " · the last step"}
                  {step.skipped > 0 && ` · about ${step.skipped} steps before this are left out`}
                </p>
                <p className="line-clamp-3 text-lg leading-snug font-medium wrap-anywhere">{sayStep(step)}</p>
              </>
            ) : (
              <NoStep trace={trace} isStarted={isStarted} loading={loading} timeLimitMs={timeLimitMs} />
            )}
          </div>
          <div tabIndex={0} role="region" aria-label="What Python holds now" className="min-h-0 overflow-y-auto focus-visible:-outline-offset-2">
            {step && <State step={step} printed={printedUntil(steps, at)} />}
          </div>
        </div>

        <footer className="grid gap-2">
          {trace !== null && trace !== "failed" && hasSteps && <CutNote trace={trace} timeLimitMs={timeLimitMs} />}
          {hasSteps ? (
            <div className="grid gap-x-6 gap-y-1 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="flex items-center gap-4">
                <label htmlFor={sliderId} className="text-muted shrink-0 text-sm tabular-nums">Step {at + 1} of {steps.length}</label>
                <input
                  id={sliderId}
                  type="range"
                  min={1}
                  max={steps.length}
                  value={at + 1}
                  aria-valuetext={`Step ${at + 1} of ${steps.length}`}
                  onChange={({ currentTarget }) => { goTo(Number(currentTarget.value) - 1); }}
                  className="accent-focus h-11 w-full min-w-0 cursor-pointer"
                />
              </div>
              <div role="group" aria-label="Steps" className="grid grid-cols-[auto_1fr_1.6fr_auto] gap-2 lg:grid-cols-[auto_auto_10rem_auto]">
                <QuietButton label="First step" isOff={at === 0} onClick={() => { goTo(0); }}><Icon path="M4 3v10M13 3L7 8l6 5" /></QuietButton>
                <QuietButton isOff={at === 0} onClick={() => { goTo(at - 1); }}>Back</QuietButton>
                <PrimaryButton ref={next} isOff={isLast(at, steps)} onClick={() => { goTo(at + 1); }}>Next</PrimaryButton>
                <QuietButton label="Last step" isOff={isLast(at, steps)} onClick={() => { goTo(steps.length - 1); }}><Icon path="M12 3v10M3 3l6 5-6 5" /></QuietButton>
              </div>
            </div>
          ) : (
            <div className="flex min-h-12 gap-3">
              {trace === null && isStarted && <QuietButton onClick={() => getRunner()?.stop()}>Stop</QuietButton>}
              {trace !== null && <QuietButton onClick={() => { record(chosen); }}>Try again</QuietButton>}
            </div>
          )}
        </footer>
      </div>
    </dialog>
  );
}

const isLast = (at: number, steps: readonly TraceStep[]) => at === steps.length - 1;
const printedUntil = (steps: readonly TraceStep[], at: number) => steps.slice(0, at + 1).map(({ printed }) => printed).join("");

/** The code scrolls by itself, so that the line that just ran is in sight. */
function CodeInView({ code, current }: { code: string; current: TraceStep["lines"] | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const line = current?.[0];
  useEffect(() => {
    const view = box.current;
    const mark = view?.querySelector("[aria-current]");
    if (!view || !mark) return;
    const [around, inside] = [view.getBoundingClientRect(), mark.getBoundingClientRect()];
    const room = Math.min(48, around.height / 4);
    if (inside.top < around.top + room || inside.bottom > around.bottom - room) {
      view.scrollTop += inside.top - around.top - around.height / 3;
    }
  }, [line]);
  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Code" className="border-line bg-surface min-h-0 overflow-y-auto rounded-lg border focus-visible:-outline-offset-2 lg:row-span-2">
      <CodeLines code={code} current={current} isNumbered />
    </div>
  );
}

function NoStep({ trace, isStarted, loading, timeLimitMs }: { trace: RecordedTrace | "failed" | null; isStarted: boolean } & Pick<Props, "loading" | "timeLimitMs">) {
  if (trace === "failed") return <p>Python could not be loaded. Check your connection, then try again.</p>;
  if (trace === null) {
    if (isStarted) return <p>Running the code…</p>;
    return <p>{loading?.step === "downloading" ? `Getting Python ready: ${loading.percent}%` : "Getting Python ready…"}</p>;
  }
  if (trace.problem) {
    return (
      <>
        <p className="text-muted text-sm">This code cannot run yet{trace.problem.line && ` · line ${trace.problem.line.number}`}</p>
        <p className="font-medium wrap-anywhere whitespace-pre-wrap">{trace.problem.message}</p>
      </>
    );
  }
  if (trace.ending === "stopped") return <p>Stopped before the first step.</p>;
  if (trace.ending === "time-limit") return <p>This ran for {seconds(timeLimitMs)} without a step to show, so it was stopped.</p>;
  if (trace.ending === "crashed") return <p>Python stopped working during this run. Try again: it starts fresh.</p>;
  return <p>{trace.isCut ? "This code goes on without end, and has no step to show." : "This run has no step to show: it calls none of this code."}</p>;
}

const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`;

function CutNote({ trace: { steps, isCut, ending }, timeLimitMs }: { trace: RecordedTrace; timeLimitMs: number }) {
  const why = isCut
    ? `This run is too long to show whole. These are its first ${steps.length} steps.`
    : ending === "time-limit"
      ? `The run was stopped after ${seconds(timeLimitMs)}. These are the steps until then.`
      : ending === "stopped"
        ? "You stopped the run. These are the steps until then."
        : ending === "crashed" && "Python stopped working. These are the steps until then.";
  return why ? <p className="text-sm">{why}</p> : null;
}

function State({ step, printed }: { step: TraceStep; printed: string }) {
  const own = step.variables.filter(({ isOutside }) => !isOutside);
  const outside = step.variables.filter(({ isOutside }) => isOutside);
  const longer = longerValue(step);
  return (
    <div className="grid grid-cols-1 gap-4 pb-1">
      {longer !== null && (
        <Group title={["return", "yield", "spent"].includes(step.what) ? "More of the value" : "More of the message"}>
          <p className="font-mono text-sm wrap-anywhere whitespace-pre-wrap">{longer}</p>
        </Group>
      )}
      <Group title="Variables">
        {own.length ? <Variables variables={own} /> : <p className="text-muted">None yet.</p>}
        {step.hidden > 0 && <p className="text-muted text-sm">And {step.hidden} more.</p>}
      </Group>
      {outside.length > 0 && <Group title="Outside the function"><Variables variables={outside} /></Group>}
      {step.stack.some(({ call }) => call) && (
        <Group title={step.stack.length + step.deeper > 1 ? "Calls, the running one first" : "Call"}>
          <ol className="grid gap-1 font-mono text-sm">
            {[...step.stack].reverse().map(({ call, line }, index) => (
              <li key={index} className={`flex justify-between gap-3 ${index === 0 ? "font-semibold" : "text-muted"}`}>
                <span className="min-w-0 wrap-anywhere">{call.startsWith("<") || !call ? functionName(call.replace(/\(.*/s, "")) : call}</span>
                <span className="shrink-0 font-sans">{index === 0 ? "line" : "waits in line"} {line}</span>
              </li>
            ))}
          </ol>
          {step.deeper > 0 && <p className="text-muted text-sm">And {step.deeper} more that wait.</p>}
        </Group>
      )}
      {printed && (
        <Group title="Printed so far">
          <pre className="border-line bg-surface rounded-lg border p-3 font-mono text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">{printed}</pre>
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-1">
      <h3 className="text-muted text-sm">{title}</h3>
      {children}
    </section>
  );
}

/** What changed says so in words and has a bar beside it. */
function Variables({ variables }: { variables: readonly Variable[] }) {
  return (
    <ul className="grid grid-cols-1 gap-1">
      {variables.map((variable, index) => {
        const { value, change, was } = variable;
        return (
          <li key={index} className={`border-l-4 py-0.5 pr-2 pl-3 ${change ? "border-loop bg-surface" : "border-transparent"}`}>
            <span className="flex items-baseline justify-between gap-3 font-mono text-sm">
              <span className={`min-w-0 wrap-anywhere ${change ? "font-semibold" : ""}`}>{variableName(variable)} = {value}</span>
              {change && <span className="shrink-0 font-sans">{change === "new" ? "new" : "changed"}</span>}
            </span>
            {change === "changed" && was !== null && (
              <span className="text-muted block font-mono text-sm wrap-anywhere">was {was}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4 fill-none stroke-current stroke-2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

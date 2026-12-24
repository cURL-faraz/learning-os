"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { toKeep, type Attempt, type AttemptList, type SavedAttempt } from "@/attempts";
import type { Exercise } from "@/content";
import { PrimaryButton, Tabs, type Tab } from "@/ui";
import { AttemptsTab } from "./attempts-tab";
import { callsOf } from "./calls";
import type { EditorHandle } from "./code-editor";
import { readDraft, readHints, saveDraft, saveHints, type Replaced } from "./draft";
import { CodeLines } from "./code-lines";
import { QuietButton } from "./quiet-button";
import { nextFix, RunDetails, RunSummary } from "./run-results";
import { createRunner, type Loading, type Run, type Runner } from "./runner";
import { StepThrough } from "./step-through";

/** Nothing else changes the opened hints while the panel shows. */
const neverChanges = () => () => undefined;

const CodeEditor = dynamic(() => import("./code-editor").then((module) => module.CodeEditor), {
  ssr: false,
  loading: () => <div className="border-edge bg-surface h-52 rounded-lg border" />,
});

type TabId = "description" | "theory" | "solution" | "attempts" | "notes";

interface Props {
  exercise: Exercise;
  /** After each run, unless the learner stopped it. Code that ran too long or broke counts as not passed. */
  onAttempt?: (attempt: Attempt) => void;
  /** The attempts saved so far, here and on other devices. Asked each time their tab is opened. Null when the exercise is gone. */
  loadAttempts?: () => Promise<AttemptList | null>;
  /** What to read before the exercise. Without it, there is no tab for it. */
  theory?: ReactNode;
  /** Where the learner writes about the lesson. Without it, there is no tab for it. */
  notes?: ReactNode;
  /** The first time the solution is opened here. */
  onSolutionOpened?: () => void;
  /** "Skip for now". Without it, the exercise cannot be skipped. */
  onSkip?: () => void;
  /** Once it passed or was skipped, going on is the main thing to do, and running the tests is not. */
  state?: "passed" | "skipped" | "left";
  timeLimitMs?: number;
}

/**
 * One exercise: read, write, run the tests, see what to fix. Python (about 6 MB) starts loading when
 * the panel is mounted, so mount it when the learner gets to the exercise. Give it `key={exercise.id}`
 * if one exercise can replace another.
 *
 * A workspace: the task and the other tabs first, then the editor and its results, which always show: beside the
 * tabs, or below them where there is no room. Side by side the editor's letters are smaller, so that a line of 80 characters fits, also where the
 * browser rounds each letter up to a whole pixel, as Chromium on Linux does. The tabs then scroll by themselves,
 * and whichever side is shorter stays at the top, so the editor stays in sight.
 */
export function ExercisePanel(props: Props) {
  const { exercise, onAttempt, loadAttempts, theory, notes: ownNotes, onSolutionOpened, onSkip, state = "left", timeLimitMs = 10_000 } = props;
  const { title, prompt, tests, hints, solution } = exercise;
  const names = tests.map(({ name }) => name);

  const editor = useRef<EditorHandle>(null);
  const runner = useRef<Runner>(null);
  const status = useRef<HTMLDivElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState<Loading | null>({ step: "downloading", percent: 0 });
  const [hasFailedToLoad, setHasFailedToLoad] = useState(false);
  const [phase, setPhase] = useState<"idle" | "waiting" | "running">("idle");
  const [run, setRun] = useState<Run | null>(null);
  const [wasTooEarly, setWasTooEarly] = useState(false);
  const hintsBefore = useSyncExternalStore(neverChanges, () => readHints(exercise), () => 0);
  const [hintsOpened, setHintsOpened] = useState<number | null>(null);
  const hintsShown = Math.min(hintsOpened ?? hintsBefore, hints.length);
  const [tab, setTab] = useState<TabId>("description");
  const wasSolutionOpened = useRef(false);
  /** Attempts since the panel was mounted, newest first, saved or not. */
  const [attemptsHere, setAttemptsHere] = useState<readonly SavedAttempt[]>([]);
  const [saved, setSaved] = useState<AttemptList>({ attempts: [], hasMore: false });
  const [savedLoading, setSavedLoading] = useState<"loading" | "failed" | "loaded">("loaded");
  const code = useRef<HTMLDivElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  /** The learner's code that a reset, an attempt or a changed starter replaced, until they write again. */
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const [isDraftSaved, setIsDraftSaved] = useState(true);
  /** The code that the step-through is open with. */
  const [steppedCode, setSteppedCode] = useState<{ code: string; whose: string } | null>(null);
  const [calls] = useState(() => callsOf(exercise));
  const getRunner = useCallback(() => runner.current, []);
  const [keysId, loadingId] = [useId(), useId()];

  useEffect(() => {
    const current = createRunner({
      timeLimitMs,
      onLoading: (next) => {
        setHasFailedToLoad(false);
        if (next === null) setWasTooEarly(false);
        setLoading(next);
      },
      onFailure: () => {
        setLoading(null);
        setWasTooEarly(false);
        setHasFailedToLoad(true);
      },
    });
    runner.current = current;
    return () => {
      current.close();
      runner.current = null;
    };
  }, [timeLimitMs]);

  /** The editor may still be loading; then the draft is what it will show. */
  const readCode = () => editor.current?.read() ?? readDraft(exercise).code;

  async function runTests() {
    const current = runner.current;
    if (phase !== "idle" || !current) return;
    if (loading) {
      setWasTooEarly(true);
      // As with every press: what an older run said is not about this code.
      setRun(null);
      return;
    }
    setPhase("waiting");
    setRun(null);
    const ran = readCode();
    let finished: Run;
    try {
      finished = await current.run(
        ran,
        tests.map(({ code }) => code),
        () => {
          setPhase("running");
        },
      );
    } catch {
      // The runner has already said that Python could not be loaded.
      setPhase("idle");
      return;
    }
    const isStopped = finished.ending === "stopped";
    // The Stop button goes away, so do not leave the keyboard nowhere. Safari does not focus a
    // button that is clicked.
    const losesFocus = isStopped || document.activeElement === stopButton.current;
    flushSync(() => {
      setPhase("idle");
      if (runner.current === current) setRun(finished);
    });
    if (runner.current !== current) return;
    if (losesFocus) status.current?.focus();
    // On a phone it is below the editor, out of view.
    status.current?.scrollIntoView({ block: "nearest" });
    if (finished.ending === "stopped") return;
    const attempt: Attempt = {
      id: crypto.randomUUID(),
      passed: finished.passed,
      durationMs: finished.durationMs,
      ...toKeep(ran, {
        ending: finished.ending,
        tests: names.map((name, index) => ({ name, result: finished.tests[index] ?? null })),
        lastStarted: finished.lastStarted,
        problem: finished.problem,
      }),
    };
    setAttemptsHere((all) => [{ ...attempt, attemptedAt: new Date() }, ...all]);
    onAttempt?.(attempt);
  }

  function stepThrough(whose: string, code: string) {
    // The sandbox runs one thing at a time.
    if (phase === "idle") setSteppedCode({ whose, code });
  }

  async function getAttempts() {
    if (!loadAttempts) return;
    setSavedLoading("loading");
    try {
      const list = await loadAttempts();
      if (list) setSaved(list);
      setSavedLoading("loaded");
    } catch {
      setSavedLoading("failed");
    }
  }

  function openTab(id: TabId) {
    setTab(id);
    if (id === "attempts") void getAttempts();
    if (id !== "solution" || wasSolutionOpened.current) return;
    wasSolutionOpened.current = true;
    onSolutionOpened?.();
  }

  /** Puts other code in the editor, and keeps what the learner wrote with the draft. */
  function show(next: string, kept: Replaced | null) {
    editor.current?.replace(next);
    // After the editor has reported the change, which clears both.
    setReplaced(kept);
    setIsDraftSaved(saveDraft(exercise, next, kept));
  }

  function putBack(attempted: string) {
    const before = readCode();
    if (before === attempted) return;
    flushSync(() => {
      // What the learner wrote last is what is kept, also when they try one attempt after another.
      show(attempted, { code: replaced?.code ?? before, by: "attempt" });
      // What an older run said is not about this code.
      setRun(null);
      setWasTooEarly(false);
    });
    // On a phone the editor is below the tabs, out of view, and this is right under it.
    notes.current?.scrollIntoView({ block: "nearest" });
  }

  function goToEditor() {
    code.current?.focus({ preventScroll: true });
    code.current?.scrollIntoView({ block: "start" });
  }

  function resetOrBringBack() {
    if (!editor.current) return;
    const before = editor.current.read();
    show(replaced?.code ?? exercise.starter, replaced === null && before !== exercise.starter ? { code: before, by: "reset" } : null);
  }

  /** Python is loading and no run waits for it. After a failure, a run loads Python itself. */
  const isTooEarly = loading !== null && phase === "idle";
  const fix = run?.ending === "finished" ? nextFix(run, names) : null;

  // By time, because another tab or device may have run in between. The server's time counts where it is known.
  const savedAt = new Map(saved.attempts.map(({ id, attemptedAt }) => [id, attemptedAt]));
  const isHere = new Set(attemptsHere.map(({ id }) => id));
  const attempts = [
    ...attemptsHere.map((attempt) => ({ ...attempt, attemptedAt: savedAt.get(attempt.id) ?? attempt.attemptedAt })),
    ...saved.attempts.filter(({ id }) => !isHere.has(id)),
  ].sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime());
  const tabs: Tab<TabId>[] = [
    {
      id: "description",
      name: "Description",
      content: (
        <div className="grid grid-cols-1 gap-6">
          <div className="grid gap-3">
            {prompt.trim().split(/\n\s*\n/).map((paragraph, index) => (
              <p key={index} className="break-words whitespace-pre-line">
                {paragraph}
              </p>
            ))}
          </div>
          {hints.length > 0 && (
            <div>
              <ol aria-live="polite" className="grid gap-3 not-empty:mb-4">
                {hints.slice(0, hintsShown).map((hint, index) => (
                  <li key={index} className="border-edge border-l-2 pl-4">
                    <span className="text-muted block text-sm">
                      Hint {index + 1} of {hints.length}
                    </span>
                    <span className="break-words whitespace-pre-line">{hint}</span>
                  </li>
                ))}
              </ol>
              <QuietButton
                isOff={hintsShown === hints.length}
                onClick={() => {
                  const opened = Math.min(hintsShown + 1, hints.length);
                  setHintsOpened(opened);
                  saveHints(exercise, opened);
                }}
              >
                {hintsShown === 0 ? "Show a hint" : hintsShown < hints.length ? "Show the next hint" : "No more hints"}
              </QuietButton>
            </div>
          )}
        </div>
      ),
    },
    ...(theory === undefined ? [] : [{ id: "theory" as const, name: "Theory", content: theory }]),
    // It is not on the page before the learner opens it.
    {
      id: "solution",
      name: "Solution",
      content: tab === "solution" && (
        <div className="grid grid-cols-1 gap-4">
          <CodeLines code={solution} />
          <div><QuietButton isOff={phase !== "idle"} onClick={() => { stepThrough("the solution", solution); }}>Step through the solution</QuietButton></div>
        </div>
      ),
    },
    {
      id: "attempts",
      name: "Attempts",
      content: (
        <AttemptsTab
          attempts={attempts}
          hasMore={saved.hasMore}
          loading={savedLoading}
          onTryAgain={() => void getAttempts()}
          onUse={putBack}
          timeLimitMs={timeLimitMs}
        />
      ),
    },
    ...(ownNotes === undefined ? [] : [{ id: "notes" as const, name: "Notes", content: ownNotes }]),
  ];

  return (
    <section aria-label={`Exercise: ${title}`} className="@container">
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 @6xl:grid-cols-[minmax(0,1fr)_49rem] @6xl:grid-rows-[auto_1fr]">
        <h2 className="min-w-0 text-2xl font-semibold tracking-tight">{title}</h2>

        <div className="max-w-[42rem] min-w-0 @6xl:sticky @6xl:top-4 @6xl:col-start-1 @6xl:row-start-2 @6xl:self-start">
          <Tabs
            label="About this exercise"
            tabs={tabs}
            selected={tab}
            onSelect={openTab}
            panelClass="@max-6xl:[&_*]:scroll-mt-14 @6xl:max-h-[calc(100dvh-10rem)] @6xl:overflow-y-auto"
          >
            {/* It stays in sight while a long panel is read. */}
            <div className="bg-paper sticky top-0 z-10 @6xl:hidden">
              <button type="button" onClick={goToEditor} className="hover:text-focus min-h-11 cursor-pointer underline underline-offset-4">
                Go to the editor
              </button>
            </div>
          </Tabs>
        </div>

        <div className="grid min-w-0 grid-cols-1 content-start gap-5 @max-6xl:mt-4 @6xl:sticky @6xl:top-4 @6xl:col-start-2 @6xl:self-start @6xl:row-span-2 @6xl:row-start-1 @6xl:[--code-height:max(11rem,calc(100dvh-30rem))] @6xl:[--code-size:0.875rem]">
          <div ref={code} role="group" aria-label="Editor" tabIndex={-1} className="scroll-mt-4 outline-none">
            <CodeEditor
              handle={editor}
              initialCode={() => {
                const draft = readDraft(exercise);
                setReplaced(draft.replaced);
                return draft.code;
              }}
              onChange={(code) => {
                setIsDraftSaved(saveDraft(exercise, code));
                setReplaced(null);
              }}
              onRun={() => void runTests()}
              label="Your code"
              describedBy={keysId}
            />
          </div>

          {/* Side by side it never goes under the lesson's bar, however much stands above the panel. */}
          <div className="bg-paper flex flex-wrap items-center gap-3 @6xl:sticky @6xl:bottom-[var(--bar,0px)] @6xl:z-10 @6xl:-my-2 @6xl:py-2">
            <PrimaryButton isQuiet={state !== "left"} isOff={isTooEarly} describedBy={isTooEarly ? loadingId : undefined} onClick={() => void runTests()}>
              {phase === "idle" ? "Run tests" : phase === "waiting" ? "Waiting for Python…" : "Running…"}
            </PrimaryButton>
            {phase === "running" && (
              <QuietButton ref={stopButton} onClick={() => runner.current?.stop()}>
                Stop
              </QuietButton>
            )}
            {phase !== "running" && (
              <QuietButton isOff={phase !== "idle"} onClick={() => { stepThrough("your code", readCode()); }}>Step through</QuietButton>
            )}
            <QuietButton onClick={resetOrBringBack} isPlain>
              {replaced === null ? "Reset to starter" : "Bring my code back"}
            </QuietButton>
            {onSkip && state !== "passed" && (
              // It stays when it was pressed, so that the focus does.
              <QuietButton onClick={() => { if (state === "left") onSkip(); }} isOff={state === "skipped"} isPlain>
                {state === "skipped" ? "Skipped for now" : "Skip for now"}
              </QuietButton>
            )}
          </div>
          <p id={keysId} className="text-muted -mt-3 text-sm">
            Tab indents. To leave the editor, press Escape, then Tab.
          </p>
          <div ref={notes} aria-live="polite" className="empty:sr-only">
            {replaced?.by === "new starter" && (
              <p>
                This exercise has changed, so you see its new starter. Your earlier code is kept until you write here:
                select “Bring my code back” to see it.
              </p>
            )}
            {replaced?.by === "attempt" && (
              <p>The editor has the code of that attempt. To undo this, select “Bring my code back”.</p>
            )}
            {!isDraftSaved && (
              <p>
                Your latest changes could not be saved on this device. You can go on, but a reload would lose them.
              </p>
            )}
          </div>
          <p aria-live="polite" className="text-muted empty:sr-only">
            {state === "skipped" && "You can go on. This exercise waits in Review until it passes."}
          </p>

          {loading && <LoadingPython id={loadingId} loading={loading} isWaiting={phase === "waiting"} />}

          {/* While empty it takes no room but stays known to screen readers, which can miss a region that appears already filled. */}
          <div ref={status} role="status" tabIndex={-1} className="outline-none empty:sr-only">
            {hasFailedToLoad && phase === "idle" && (
              <p>Python could not be loaded. Check your connection, then run the tests again. Your code is safe.</p>
            )}
            {wasTooEarly && <p>Python is not ready yet, so the tests did not run.</p>}
            {run && <RunSummary run={run} names={names} timeLimitMs={timeLimitMs} />}
          </div>
          {fix?.line && (
            <div>
              <QuietButton onClick={() => editor.current?.goToLine(fix.line?.number ?? 1)}>
                Go to line {fix.line.number}
              </QuietButton>
            </div>
          )}
          {run && <RunDetails run={run} names={names} />}
        </div>
      </div>
      {steppedCode && (
        <StepThrough
          {...steppedCode}
          calls={calls}
          getRunner={getRunner}
          loading={loading}
          timeLimitMs={timeLimitMs}
          onClose={() => { setSteppedCode(null); }}
        />
      )}
    </section>
  );
}

function LoadingPython({ id, loading, isWaiting }: { id: string; loading: Loading; isWaiting: boolean }) {
  const isDownloading = loading.step === "downloading";
  return (
    <div className="text-muted">
      <p>
        {isDownloading ? `Getting Python ready: ${loading.percent}%` : "Starting Python"}.{" "}
        <span id={id}>
          {isWaiting ? "Your tests run as soon as it is ready." : "You can already write, and run the tests once Python is ready."}
        </span>
      </p>
      {/* Nobody knows how long starting takes, so then there is no bar. */}
      {isDownloading && (
        <progress
          aria-label="Getting Python ready"
          max={100}
          value={loading.percent}
          className="accent-focus mt-2 h-1.5 w-full max-w-xs"
        />
      )}
    </div>
  );
}

"use client";

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { BoardViewer, type BoardControls } from "@/boards";
import { SceneView } from "@/scenes";
import { PrimaryButton, PrimaryLink } from "@/ui";
import { count } from "@/words";
import { saveAttempt, saveSolutionOpened } from "./actions";
import { LessonEnd } from "./lesson-end";
import { LessonExercise } from "./lesson-exercise";
import type { LessonView, PartView, Standing, StepView } from "./lesson-view";
import { Prose } from "./prose";
import { openQuestion, QuestionCard, type QuestionState } from "./question-card";
import { StepRail } from "./step-rail";
import { usePlace } from "./use-place";

interface Props {
  lesson: LessonView;
  initial: number;
  sessionEnd: number | null;
  standing: Standing;
}

/** These use the arrow keys themselves. */
const usesArrows = "input, textarea, select, [contenteditable], [role=textbox], [role=slider], [role=tablist], [data-scrolls]";
const quiet =
  "border-edge hover:border-focus bg-paper aria-disabled:border-line aria-disabled:text-muted min-h-12 min-w-28 cursor-pointer rounded-lg border px-5 transition-colors aria-disabled:cursor-default";

/** One step of a lesson at a time. */
export function LessonPlayer(props: Props) {
  // The lesson as it was opened. A later copy may have other steps, and the place counts in this one.
  const [{ lesson, initial, sessionEnd, standing: known }] = useState(props);
  const { steps } = lesson;
  const titles = steps.map(({ title }) => title);
  const place = usePlace({ lessonId: lesson.id, titles, step: initial, sessionEnd, standing: known });
  const { step, isSeen, moves, isLast, unsaved, standing, goTo, goOn, goBack, followExercise } = place;
  const [questions, setQuestions] = useState<Readonly<Record<string, QuestionState>>>({});

  const top = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const board = useRef<BoardControls>(null);
  const boardPlace = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moves) return;
    top.current?.scrollIntoView({ block: "start" });
    start.current?.focus({ preventScroll: true });
  }, [moves]);

  const passStep = () => {
    if (isLast) end.current?.focus();
    else goOn();
  };
  const onNext = () => {
    if (!board.current) {
      passStep();
      return;
    }
    // On a phone the text comes first. Bring the board up, and move it only if it was in view, so no
    // stage passes unseen.
    const { top: boardTop = 0 } = boardPlace.current?.getBoundingClientRect() ?? {};
    const wasInView = boardTop < window.innerHeight * 0.6;
    if (boardTop > window.innerHeight * 0.3) boardPlace.current?.scrollIntoView({ block: "start" });
    if (wasInView) board.current.goOn();
  };
  const onPrevious = () => {
    if (!board.current?.goBack()) goBack();
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!isSeen || (event.target instanceof Element && event.target.closest(usesArrows))) return;
    if (event.key === "ArrowRight" && !isLast) goOn();
    else if (event.key === "ArrowLeft") goBack();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => { onKeyDown(event); };
    window.addEventListener("keydown", listen);
    return () => { window.removeEventListener("keydown", listen); };
  }, []);

  const current = steps[step];
  if (!current) return null;
  const hasBoard = current.core.some((part) => part.kind === "board" && part.result.ok);
  const left = steps.flatMap(({ core }, index) =>
    core.flatMap((part) =>
      part.kind === "exercise" && standing.exercisesLeft.includes(part.exercise.id) ? { title: part.exercise.title, step: index } : [],
    ),
  );
  const { id: lessonId } = lesson;

  const showPart = (part: PartView) => {
    switch (part.kind) {
      case "text":
        return <Prose html={part.html} />;
      case "board":
        return part.result.ok ? (
          <div ref={boardPlace} className="scroll-mt-4">
            <BoardViewer board={part.result.board} controls={board} onPassed={passStep} />
          </div>
        ) : (
          <div className="border-edge rounded-xl border border-dashed p-6">
            <p className="font-semibold">This board can’t be shown</p>
            <p className="text-muted mt-1">{part.result.reason} You can go on without it.</p>
          </div>
        );
      case "scene":
        return <SceneView scene={part.scene} />;
      case "exercise": {
        const { exercise } = part;
        return (
          <LessonExercise
            exercise={exercise}
            onAttempt={(attempt) => { followExercise(saveAttempt({ lessonId, exerciseId: exercise.id, ...attempt })); }}
            onSolutionOpened={() => { followExercise(saveSolutionOpened({ lessonId, exerciseId: exercise.id })); }}
          />
        );
      }
      case "question": {
        const { question } = part;
        return (
          <QuestionCard
            lessonId={lessonId}
            question={question}
            state={questions[question.id] ?? openQuestion(question)}
            onChange={(state) => { setQuestions((all) => ({ ...all, [question.id]: state })); }}
          />
        );
      }
    }
  };

  return (
    <div ref={top} data-wide className="scroll-mt-4">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 sm:mb-10">
        <h1 dir="auto" className="text-muted text-base leading-snug font-normal tracking-normal">{lesson.title}</h1>
        {isSeen && <StepRail titles={titles} step={step} isDone={standing.isDone} onPick={goTo} />}
        {!moves && (
          <p className="text-muted w-full">
            About {count(lesson.timeBox, "minute")} in all. Your place is saved as you go.
          </p>
        )}
      </div>

      {isSeen ? (
        <StepContent key={step} step={current} heading={start} showPart={showPart} hasMoved={moves > 0} />
      ) : (
        <div className="mx-auto max-w-[42rem]">
          <h2 ref={start} tabIndex={-1} className="text-3xl font-semibold tracking-tight outline-none">This session ends here.</h2>
          <p className="text-muted mt-2">
            Next time you start at step {step + 1} of {titles.length}.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <PrimaryLink href="/">Go to Today</PrimaryLink>
            <button type="button" onClick={place.keepGoing} className={quiet}>Keep going</button>
          </div>
        </div>
      )}

      {isLast && isSeen && (
        <div ref={end} tabIndex={-1} aria-live="polite" className="mx-auto mt-12 max-w-[42rem] outline-none">
          <LessonEnd outcome={lesson.outcome} total={titles.length} isDone={standing.isDone} left={left} onPick={goTo} />
        </div>
      )}

      <p role="status" className="mx-auto max-w-[42rem]">
        {unsaved && <span className="mt-8 block">{unsavedText(unsaved, isSeen)}</span>}
      </p>

      {isSeen && (
        <div className="bg-paper border-line sticky bottom-0 mt-10 flex justify-between gap-3 border-t py-3">
          <button type="button" aria-disabled={step === 0 && !hasBoard} onClick={onPrevious} className={quiet}>Previous</button>
          {(!isLast || hasBoard) && <PrimaryButton onClick={onNext}>Next</PrimaryButton>}
        </div>
      )}
    </div>
  );
}

function unsavedText(what: "place" | "exercise", isSeen: boolean): string {
  if (what === "exercise") return "Your exercise result could not be saved. Run the tests or open the solution again.";
  return isSeen
    ? "Your place could not be saved. It is tried again at the next step."
    : "Your place could not be saved. Keep going tries it again.";
}

interface StepContentProps {
  step: StepView;
  heading: Ref<HTMLHeadingElement>;
  showPart: (part: PartView) => ReactNode;
  hasMoved: boolean;
}

/**
 * With a visual: that on the left and the rest on the right, or all in the order written on a phone.
 * Without one: a single column that is easy to read. An exercise gets the full width.
 */
function StepContent({ step, heading, showPart, hasMoved }: StepContentProps) {
  const { title, core, underTheHood, sources } = step;
  const hasVisual = core.some(({ kind }) => kind === "board" || kind === "scene");
  const hasExercise = core.some(({ kind }) => kind === "exercise");
  const more = (underTheHood !== null || sources.length > 0) && (
    <div className="border-line border-t">
      {underTheHood && (
        <details className="group border-line border-b">
          <Fold name="Under the hood" note={`${underTheHood.readingMinutes} min read`} />
          <div className="pb-5">
            <Prose html={underTheHood.html} />
          </div>
        </details>
      )}
      {sources.length > 0 && (
        <details className="group">
          <Fold name="Source" note="" />
          <ul className="text-muted grid gap-3 pb-4">
            {sources.map(({ source, detail }, index) => (
              <li key={index}>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-ink inline-block min-h-11 py-2 underline underline-offset-4">
                    {source.title}
                  </a>
                ) : (
                  <span className="text-ink">{source.title}</span>
                )}
                {detail && <span className="prose block" dangerouslySetInnerHTML={{ __html: detail }} />}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
  const rows = core.length + 1;
  return (
    <div
      className={`grid grid-cols-1 gap-y-6 ${hasMoved ? "animate-step-in" : ""} ${
        hasVisual ? "gap-x-12 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:grid-rows-(--rows)" : `mx-auto w-full *:max-w-[42rem] ${hasExercise ? "max-w-5xl" : "max-w-[42rem]"}`
      }`}
      // The last row takes what is left of the visual's height, so the text stays together at the top.
      style={hasVisual ? ({ "--rows": `repeat(${rows}, auto) 1fr` } as CSSProperties) : undefined}
    >
      <h2 ref={heading} tabIndex={-1} dir="auto" className="text-3xl leading-tight font-semibold tracking-tight text-balance outline-none sm:text-4xl lg:col-start-auto">
        {title}
      </h2>
      {core.map((part, index) => {
        const isVisual = part.kind === "board" || part.kind === "scene";
        const place = hasVisual ? (isVisual ? "lg:col-start-1 lg:row-start-1 lg:row-end-[-1]" : "lg:col-start-2") : part.kind === "exercise" ? "max-w-none!" : "";
        return <div key={index} className={`min-w-0 ${place}`}>{showPart(part)}</div>;
      })}
      {more && <div className={`min-w-0 ${hasVisual ? "lg:col-start-2" : ""}`}>{more}</div>}
    </div>
  );
}

function Fold({ name, note }: { name: string; note: string }) {
  return (
    <summary className="hover:text-focus flex min-h-12 cursor-pointer list-none items-center gap-3 transition-colors [&::-webkit-details-marker]:hidden">
      <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 fill-none stroke-current stroke-2 transition-transform group-open:rotate-90">
        <path d="M4 2l4 4-4 4" />
      </svg>
      <span className="font-medium">{name}</span>
      {note && <span className="text-muted">{note}</span>}
    </summary>
  );
}

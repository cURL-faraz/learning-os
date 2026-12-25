"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { BoardViewer, nextLabel, unknownMoves, type BoardControls, type BoardMoves } from "@/boards";
import type { Mark } from "@/marks";
import type { OwnNotes } from "@/notes";
import type { ParkedQuestion } from "@/questions";
import { ExercisePanel } from "@/runner";
import { SceneView } from "@/scenes";
import { PrimaryButton, PrimaryLink } from "@/ui";
import { count } from "@/words";
import { OwnNotesField } from "../../notes/own-notes-field";
import { useOwnNotes } from "../../notes/use-own-notes";
import { saveAttempt, saveSkip, saveSolutionOpened, showAttempts } from "./actions";
import { LessonEnd } from "./lesson-end";
import type { LessonView, PartView } from "./lesson-view";
import { entriesOf } from "./marks/entries";
import { MarkIcon } from "./marks/looks";
import { MarkList, MarkListButton, MarkMap } from "./marks/mark-map";
import { MarkMenu } from "./marks/mark-menu";
import { MarkNews } from "./marks/mark-news";
import { MarkedText } from "./marks/marked-text";
import { useMarks } from "./marks/use-marks";
import { ParkedBox } from "./parked/parked-box";
import { StepQuestions } from "./parked/step-questions";
import { useParked } from "./parked/use-parked";
import { openQuestion, QuestionCard, type QuestionState } from "./question-card";
import { isPageOutdated, type Standing } from "./standing";
import { StepContent } from "./step-content";
import { StepRail } from "./step-rail";
import { Theory } from "./theory";
import { useLatestCopy } from "./use-latest-copy";
import { usePlace } from "./use-place";
import { useVisual } from "./use-visual";

interface Props {
  lesson: LessonView;
  initial: number;
  /** The furthest step that was seen before. */
  furthest: number;
  marks: Mark[];
  parkedQuestions: ParkedQuestion[];
  ownNotes: OwnNotes;
  /** Who can be asked, or null when questions are only parked. */
  askName: string | null;
  sessionEnd: number | null;
  visitUntil: number | null;
  standing: Standing;
  earlierSaves?: (() => Promise<unknown>) | undefined;
}

/** These use the arrow keys themselves. A scene's drawing scrolls with them, and so does a board's whole map. The menu for marks only covers the lesson. A board's stages move with the lesson. */
const usesArrows = "[data-scene] [role=group], input, textarea, select, [contenteditable], [role=textbox], [role=slider], [role=tablist], [role=tabpanel], [data-scrolls], pre, [popover]";
const quiet =
  "border-edge hover:border-focus bg-paper aria-disabled:border-line aria-disabled:text-muted min-h-12 min-w-28 cursor-pointer rounded-lg border px-5 transition-colors aria-disabled:cursor-default";

/** One step of a lesson at a time. */
export function LessonPlayer(props: Props) {
  const { isOpen, left } = useLatestCopy(props.lesson);
  if (isOpen) return <OpenLesson {...props} initial={left?.step ?? props.initial} earlierSaves={left?.saved} />;
  return (
    <>
      <h1 dir="auto" className="text-muted text-base leading-snug font-normal tracking-normal">{props.lesson.title}</h1>
      <p role="status" className="mt-8 text-xl">Opening the step you left…</p>
    </>
  );
}

function OpenLesson(props: Props) {
  // The lesson as it was opened. A later copy may have other steps, and the place counts in this one.
  const [{ lesson, initial, furthest, sessionEnd, visitUntil, standing: known, marks: savedMarks, parkedQuestions, askName, earlierSaves }] = useState(props);
  const { steps } = lesson;
  const titles = steps.map(({ title }) => title);
  const place = usePlace({ lessonId: lesson.id, copy: props.lesson, titles, step: initial, furthest, sessionEnd, visitUntil, standing: known, earlierSaves });
  const { step, isSeen, moves, isLast, standing, goTo, goOn, goBack } = place;
  const [questions, setQuestions] = useState<Readonly<Record<string, QuestionState>>>({});

  const top = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const board = useRef<BoardControls>(null);
  const [boardMoves, setBoardMoves] = useState<BoardMoves>(unknownMoves);
  const visual = useVisual(board);
  /** Exercises passed or skipped since the lesson was opened, saved or not. */
  const [doneHere, setDoneHere] = useState<Readonly<Record<string, "passed" | "skipped">>>({});

  useEffect(() => {
    if (!moves) return;
    top.current?.scrollIntoView({ block: "start" });
    start.current?.focus({ preventScroll: true });
  }, [moves]);
  // After the effect above: going to a mark ends at the mark, not at the top of its step.
  const marks = useMarks({ lessonId: lesson.id, steps, initial: savedMarks, place, isVisit: visitUntil !== null });
  const parked = useParked({ lesson, initial: parkedQuestions, place, marks });
  const entries = entriesOf(marks, parked);
  const notes = useOwnNotes(lesson.id, props.ownNotes);
  const { beforeOpenAgain } = place;
  const { save: saveNotes } = notes;
  useEffect(() => beforeOpenAgain(saveNotes), [beforeOpenAgain, saveNotes]);

  // Runs while Next, which is about to go, still has the focus. That would otherwise be lost.
  const keepFocus = useCallback(
    (button: HTMLButtonElement) => () => {
      if (button === document.activeElement) end.current?.focus({ preventScroll: true });
    },
    [],
  );

  const onNext = () => {
    if (board.current) board.current.goOn();
    else if (!visual.bringBack()) goOn();
  };
  const onPrevious = () => {
    if (board.current) board.current.goBack();
    else goBack();
  };

  const current = steps[step];
  const hasBoard = current?.core.some((part) => part.kind === "board" && part.result.ok) ?? false;
  // The first press may only bring the board to the screen.
  const nextText = hasBoard && visual.isBoardAway ? "See the board" : nextLabel(hasBoard && boardMoves.hasStageLeft);
  const hasNext = !isLast || (hasBoard && boardMoves.canGoOn);

  // The one listener for the arrow keys: they do what Previous and Next do.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!isSeen || (event.target instanceof Element && event.target.closest(usesArrows))) return;
    if (event.key === "ArrowRight" && hasNext) onNext();
    else if (event.key === "ArrowLeft") onPrevious();
    else return;
    // Else a focused drawing would scroll as well.
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => { onKeyDown(event); };
    window.addEventListener("keydown", listen);
    return () => { window.removeEventListener("keydown", listen); };
  }, []);

  if (!current) return null;
  const stateOf = (exerciseId: string) => {
    const [here, saved] = [doneHere[exerciseId], standing.exercises[exerciseId]?.state];
    return here === "passed" || saved === "passed" ? "passed" : (here ?? saved ?? "left");
  };
  const hasExerciseToDo = current.core.some((part) => part.kind === "exercise" && stateOf(part.exercise.id) === "left");
  const isEndGone = isLast && isSeen && place.isPlaceSaved && isPageOutdated(steps, standing);
  const { id: lessonId } = lesson;
  const { isVisit } = place;

  const showPart = (part: PartView, index: number) => {
    switch (part.kind) {
      case "text":
        return <MarkedText blocks={marks.text.core[index] ?? []} marks={marks} parked={parked} />;
      case "board":
        return part.result.ok ? (
          <div ref={visual.watch} className="scroll-mt-4">
            <BoardViewer
              board={part.result.board}
              controls={board}
              page={visual.page}
              onPassed={isLast ? undefined : goOn}
              onLeft={step === 0 ? undefined : goBack}
              onMoved={setBoardMoves}
            />
          </div>
        ) : (
          <div className="border-edge rounded-xl border border-dashed p-6">
            <p className="font-semibold">This board can’t be shown</p>
            <p className="text-muted mt-1">{part.result.reason} You can go on without it.</p>
          </div>
        );
      case "scene":
        return (
          <div ref={visual.watch} data-scene className="scroll-mt-4">
            <SceneView scene={part.scene} onReady={visual.onReady} />
          </div>
        );
      case "exercise": {
        const { exercise } = part;
        return (
          <ExercisePanel
            key={exercise.id}
            exercise={exercise}
            state={stateOf(exercise.id)}
            onAttempt={(attempt) => {
              if (attempt.passed) setDoneHere((all) => ({ ...all, [exercise.id]: "passed" }));
              place.saveWork(() => saveAttempt({ lessonId, exerciseId: exercise.id, isVisit, ...attempt }));
            }}
            loadAttempts={async () => {
              const list = await showAttempts({ lessonId, exerciseId: exercise.id });
              if (!list) place.noteChange();
              return list;
            }}
            theory={<Theory steps={steps.slice(0, step)} onPick={goTo} />}
            notes={
              <div className="grid grid-cols-1 gap-3">
                <OwnNotesField notes={notes} />
                <Link href={`/notes/${lessonId}`} className="hover:text-focus inline-flex min-h-11 items-center underline underline-offset-4">See the cheat sheet</Link>
              </div>
            }
            onSolutionOpened={() => { place.saveWork(() => saveSolutionOpened({ lessonId, exerciseId: exercise.id, isVisit })); }}
            onSkip={() => {
              setDoneHere((all) => ({ ...all, [exercise.id]: "skipped" }));
              place.saveWork(() => saveSkip({ lessonId, exerciseId: exercise.id, isVisit }));
            }}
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
            onSave={place.answerQuestion}
            onLessonChanged={place.noteChange}
          />
        );
      }
    }
  };

  return (
    // At least as high as the screen below its scroll margin, and with nothing under the bar: so Next is
    // always at the bottom of the screen, however short the step.
    // On a wide screen it starts higher than other pages, so that a board there shows with its words as the lesson opens.
    <div ref={top} data-wide className="relative -mb-10 lg:-mt-10 flex min-h-[calc(100dvh-1rem)] scroll-mt-4 flex-col wrap-anywhere sm:-mb-16">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 sm:mb-10">
        <h1 dir="auto" className="text-muted text-base leading-snug font-normal tracking-normal">{lesson.title}</h1>
        {isSeen && <StepRail titles={titles} step={step} furthest={place.furthest} onPick={goTo} />}
        {isSeen && <MarkListButton marks={marks} entries={entries} />}
        {isSeen && <MarkList marks={marks} entries={entries} />}
        {!moves && (
          <p className="text-muted order-1 w-full">
            About {count(lesson.timeBox, "minute")} in all. Your place is saved as you go.
          </p>
        )}
      </div>

      {isSeen ? (
        <StepContent key={step} step={current} heading={start} showPart={showPart} hood={<MarkedText blocks={marks.text.underTheHood} marks={marks} parked={parked} />} hasMoved={moves > 0} />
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

      {isSeen && <StepQuestions parked={parked} />}

      {isLast && isSeen && (
        <div ref={end} tabIndex={-1} aria-live="polite" className="mx-auto mt-12 max-w-[42rem] outline-none">
          {!isEndGone && <LessonEnd lesson={lesson} standing={standing} onPick={goTo} />}
        </div>
      )}

      <div className="min-h-10 grow" />
      <div data-bar className="bg-paper sticky bottom-0">
        <MarkNews marks={marks} parked={parked} />
        <Messages place={place} isEndGone={isEndGone} />
        {isSeen && (
          <div className="border-line flex justify-between gap-3 border-t py-3">
            <button type="button" aria-disabled={step === 0 && !boardMoves.canGoBack} onClick={onPrevious} className={quiet}>Previous</button>
            <button
              type="button"
              title="Park a question (P)"
              aria-label="Park a question"
              aria-keyshortcuts="p"
              // Keeps what is selected: the question is about that.
              onMouseDown={(event) => { event.preventDefault(); }}
              onClick={({ currentTarget }) => { parked.openHere(currentTarget); }}
              className="hover:text-focus flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 transition-colors"
            >
              <MarkIcon look="question" />
              <span className="max-sm:hidden">Park a question</span>
            </button>
            {/* Else the button before it would stand where Next was a moment ago. */}
            {!hasNext && <span className="min-w-28" />}
            {hasNext && <PrimaryButton ref={keepFocus} isQuiet={isLast || hasExerciseToDo} onClick={onNext}>{nextText}</PrimaryButton>}
          </div>
        )}
      </div>
      {isSeen && <MarkMap entries={entries} titles={titles} step={step} />}
      <MarkMenu marks={marks} parked={parked} />
      <ParkedBox parked={parked} askName={askName} />
    </div>
  );
}

/** What went wrong with saving, right above the bar's buttons, and the way to mend it. */
function Messages({ place, isEndGone }: { place: ReturnType<typeof usePlace>; isEndGone: boolean }) {
  const { unsaved, isTrying, tryAgain, openAgain } = place;
  const box = useRef<HTMLDivElement>(null);
  // Runs while the button that is about to go still has the focus, which would otherwise be lost.
  const keepFocus = useCallback(
    (button: HTMLButtonElement) => () => {
      if (button === document.activeElement) box.current?.focus({ preventScroll: true });
    },
    [],
  );
  const what = [unsaved.place && "place", unsaved.work && "progress on the exercise"].filter(Boolean).join(" and your ");
  const hasChanged = place.hasChanged || isEndGone;
  return (
    <div ref={box} role="status" tabIndex={-1} className={`grid gap-3 outline-none ${hasChanged || what ? "border-line border-t py-3" : ""}`}>
      {what !== "" && (
        <div className="flex items-center gap-4">
          <span>Your {what} could not be saved.</span>
          <button ref={keepFocus} type="button" aria-disabled={isTrying} onClick={() => void tryAgain()} className={`${quiet} shrink-0`}>
            {isTrying ? "Trying again…" : "Try again"}
          </button>
        </div>
      )}
      {hasChanged && (
        <div className="flex items-center gap-4">
          <span>This lesson has changed.</span>
          {/* Saves first what is not saved yet, and stays here if that fails. */}
          <PrimaryButton isQuiet={!isEndGone} isOff={isTrying} onClick={() => void openAgain()}>Open it again</PrimaryButton>
        </div>
      )}
    </div>
  );
}

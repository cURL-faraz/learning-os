"use client";

import { useCallback, useEffect, useEffectEvent, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { handDrawn } from "./font";
import { centre, contains, grow, union, type Box } from "./geometry";
import type { Colour } from "./palette";
import { phone } from "./phone";
import type { Board, Piece, Stage } from "./read-board";
import { largestScale, useMap } from "./use-map";
import { useSwipe } from "./use-swipe";
import { lookAt, viewBox } from "./view-box";

// Whole class names, so Tailwind finds them.
const strokes: Record<Colour, string> = {
  paper: "stroke-surface",
  ink: "stroke-board-ink",
  quiet: "stroke-muted",
  boundary: "stroke-boundary",
  loop: "stroke-loop",
  monitor: "stroke-monitor",
  resultSoft: "stroke-result-soft",
  agentSoft: "stroke-agent-soft",
  storeSoft: "stroke-store-soft",
};
const fills: Record<Colour, string> = {
  paper: "fill-surface",
  ink: "fill-board-ink",
  quiet: "fill-muted",
  boundary: "fill-boundary",
  loop: "fill-loop",
  monitor: "fill-monitor",
  resultSoft: "fill-result-soft",
  agentSoft: "fill-agent-soft",
  storeSoft: "fill-store-soft",
};

interface Props {
  board: Board;
  /** Called when the learner goes on from the last stage. */
  onPassed?: (() => void) | undefined;
  /** Called when the learner goes back from the first stage. */
  onLeft?: (() => void) | undefined;
  /** For a lesson with its own Next, Previous and arrow keys: they move the board, which then does not listen for keys. */
  controls?: Ref<BoardControls>;
  /** The page around a board in a lesson, which keeps it on the screen. */
  page?: BoardPage;
  /** Told each time one of them changes, for the buttons that show it. */
  onMoved?: (can: BoardMoves) => void;
}

export interface BoardPage {
  /** Asked before any move. True when the board had to be brought to the screen first, and that was all. */
  bringBack: () => boolean;
  /** Told while the page is still as it was. */
  onMapOpening: () => void;
  /** These are told once the page shows the change. */
  onMapOpened: () => void;
  onMapClosed: () => void;
  onStage: () => void;
}

export interface BoardMoves {
  /** False at the first stage, unless there is an `onLeft`. */
  canGoBack: boolean;
  /** False at the last stage, unless there is an `onPassed`. */
  canGoOn: boolean;
  /** Going on shows another stage, and does not leave the board. */
  hasStageLeft: boolean;
}

export interface BoardControls {
  goOn: () => void;
  goBack: () => void;
  /** The box the board is drawn in, without its words. */
  drawing: () => HTMLElement | null;
  /** What the stage, or the whole map, says in words. */
  words: () => HTMLElement | null;
}

/** What a board can do before it has said so itself. */
export const unknownMoves: BoardMoves = { canGoBack: false, canGoOn: true, hasStageLeft: true };

/** A stage is called a scene on the screen. */
export const nextLabel = (hasStageLeft: boolean) => (hasStageLeft ? "Next scene" : "Next step");

/**
 * Shows a board stage by stage. Its buttons, a swipe and the left and right arrow keys all move through
 * it the same way. The whole map can be opened at any stage, and goes back to that stage.
 */
export function BoardViewer({ board, onPassed, onLeft, controls, page, onMoved }: Props) {
  const last = board.stages.length;
  const [stage, setStage] = useState(1);
  const [isMap, setIsMap] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const title = useRef<SVGGElement>(null);
  const words = useRef<HTMLDivElement>(null);
  /** The camera of a stage would cut the title of the drawing. */
  const [isTitleCut, setTitleCut] = useState(false);
  /** Which new part the learner was last taken to, so that every one gets its turn. */
  const lastPart = useRef(0);
  const [hidden, setHidden] = useState<HiddenPart>();
  const detailId = useId();

  // The title comes first, with a line under it. The source follows.
  const titleEnd = board.always.findIndex((piece) => "d" in piece) + 1;
  const hasStageLeft = stage < last;
  const canGoBack = isMap || stage > 1 || onLeft !== undefined;
  const canGoOn = hasStageLeft || onPassed !== undefined;
  const map = useMap({ view: scroller, svg: drawing, board, isMap });

  function goOn() {
    if (!canGoOn || page?.bringBack()) return;
    if (hasStageLeft) show(stage + 1);
    else onPassed?.();
  }

  function goBack() {
    // Leaving to the step before passes over nothing.
    if (!isMap && stage === 1) onLeft?.();
    else if (!page?.bringBack()) show(isMap ? stage : stage - 1);
  }

  /** Leaves the whole map, too. At once, because the page can only be put right around what already shows. */
  function show(next: number) {
    flushSync(() => {
      setIsMap(false);
      setStage(next);
    });
    if (isMap) page?.onMapClosed();
    if (next !== stage) page?.onStage();
  }

  function openMap() {
    page?.onMapOpening();
    map.reset();
    flushSync(() => { setIsMap(true); });
    page?.onMapOpened();
  }
  useImperativeHandle(controls, () => ({ goOn, goBack, drawing: () => scroller.current, words: () => words.current }));
  const swipe = useSwipe({ onForward: goOn, onBack: goBack });

  useEffect(() => {
    onMoved?.({ canGoBack, canGoOn, hasStageLeft });
    return () => onMoved?.(unknownMoves);
  }, [canGoBack, canGoOn, hasStageLeft, onMoved]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable], [role=slider], [data-scrolls]")) return;
    if (event.key === "ArrowRight" && canGoOn) goOn();
    else if (event.key === "ArrowLeft" && canGoBack) goBack();
    else return;
    event.preventDefault();
  });
  const usesKeys = !controls;
  useEffect(() => {
    if (!usesKeys) return;
    const listen = (event: KeyboardEvent) => {
      onKeyDown(event);
    };
    window.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
    };
  }, [usesKeys]);

  const current = board.stages[stage - 1];
  // Before the browser paints, so that the drawing has its height when the page is put right around it.
  useLayoutEffect(() => {
    const [view, svg, heading] = [scroller.current, drawing.current, title.current];
    if (!view || !svg || !heading || !current || isMap) return;
    lastPart.current = 0;
    const findHidden = () => {
      const seen = viewBox(view, svg, board.width);
      setTitleCut(!contains(grow(seen, 2), boxOf(heading)));
      const next = nextHidden(current.parts, lastPart.current, seen);
      // Scrolling asks again and again; mostly the answer stays the same.
      setHidden((known) => (JSON.stringify(known) === JSON.stringify(next) ? known : next));
    };
    const place = () => {
      svg.style.minWidth = `${board.width * stageScale(view, current)}px`;
      const seen = viewBox(view, svg, board.width);
      const fits = ({ w, h }: Box) => w <= seen.w && h <= seen.h;
      const withTitle = union([boxOf(heading), current.whole]);
      lookAt(view, svg, board.width, centre(fits(withTitle) ? withTitle : fits(current.whole) ? current.whole : current.focus));
      findHidden();
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(view);
    // Its size changes when its font comes.
    observer.observe(heading);
    view.addEventListener("scroll", findHidden);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", findHidden);
    };
  }, [board.width, current, isMap]);

  function showHidden() {
    if (!hidden || !scroller.current || !drawing.current) return;
    lastPart.current = hidden.index;
    lookAt(scroller.current, drawing.current, board.width, centre(hidden.box));
  }

  // Runs while a button that is about to go still has the focus, which would otherwise be lost.
  const keepFocus = useCallback(
    (button: HTMLButtonElement) => () => {
      if (button === document.activeElement) scroller.current?.focus({ preventScroll: true });
    },
    [],
  );

  return (
    <section aria-label={`Board: ${board.title}`} data-map={isMap || undefined}>
      <div
        ref={scroller}
        role="group"
        aria-label="Drawing"
        tabIndex={0}
        // A map wider than its view: the arrow keys move over it while it has the focus.
        data-scrolls={(isMap && map.isWider) || undefined}
        {...(isMap ? map.drag : swipe)}
        style={{ height: isMap ? map.viewHeight : undefined }}
        className={`bg-surface border-line overflow-auto overscroll-x-contain scroll-smooth rounded-xl border ${controls ? `max-h-[50svh] ${isMap ? "lg:max-h-[max(50svh,100svh-16rem)]" : ""}` : "max-h-[60svh] sm:max-h-[72svh]"} ${isMap ? "grid cursor-grab select-none active:cursor-grabbing" : ""}`}
      >
        <svg
          viewBox={`0 0 ${board.width} ${board.height}`}
          role="img"
          // Else some browsers, such as Chromium on Linux, round every letter to whole pixels, and
          // text gets wider or narrower than the generator measured.
          textRendering="geometricPrecision"
          aria-label={board.title}
          aria-describedby={detailId}
          ref={drawing}
          // No transition: the short one that reduced motion gives everything would hide its new size from the code that scrolls to a place on it.
          className={`${handDrawn.className} block transition-none ${isMap ? "m-auto" : "mx-auto w-full"}`}
          style={isMap ? { width: map.drawingWidth } : { maxWidth: board.width * largestScale, minWidth: board.width * phone.usual }}
        >
          <g ref={title} className={`transition-opacity duration-500 ${isTitleCut && !isMap ? "invisible opacity-0" : ""}`}>
            <Pieces pieces={board.always.slice(0, titleEnd)} />
          </g>
          <Pieces pieces={board.always.slice(titleEnd)} />
          {board.stages.map(({ pieces }, i) => (
            <g key={i} data-stage={i + 1} className={`transition-opacity duration-500 ${emphasis(i + 1, stage, isMap)}`}>
              <Pieces pieces={pieces} />
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {isMap ? (
          <>
            <Control ref={keepFocus} onPress={map.zoomOut} isOff={!map.canZoomOut}>
              Zoom out
            </Control>
            <Control ref={keepFocus} onPress={map.fit} isOff={!map.canZoomOut}>
              Fit
            </Control>
            <Control ref={keepFocus} onPress={map.zoomIn} isOff={!map.canZoomIn}>
              Zoom in
            </Control>
          </>
        ) : (
          <div className="flex items-center justify-between gap-2 max-sm:w-full sm:gap-3">
            <Control onPress={goBack} isOff={!canGoBack}>
              {stage === 1 && onLeft ? "Previous step" : "Previous scene"}
            </Control>
            <p aria-live="polite" className="text-muted text-sm whitespace-nowrap tabular-nums">
              Scene {stage} of {last}
            </p>
            <Control onPress={goOn} isOff={!canGoOn}>
              {nextLabel(hasStageLeft || !onPassed)}
            </Control>
          </div>
        )}
      </div>
      <div ref={words} aria-live="polite" className="mt-3 max-w-[60ch]">
        <p className="font-medium">{isMap ? board.goal : current?.title}</p>
        {!isMap && <p>{current?.text}</p>}
        <p id={detailId} className="sr-only">
          {isMap ? board.stages.map(({ detail }) => detail).join(" ") : current?.detail}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Control onPress={isMap ? () => { show(stage); } : openMap}>{isMap ? "Back to scenes" : "Whole map"}</Control>
        {hidden && !isMap && (
          <Control ref={keepFocus} onPress={showHidden}>
            {hidden.label}
          </Control>
        )}
        {(!isMap || map.isWider || map.isHigher) && (
          <p className="text-muted text-sm sm:ml-1">
            <span className="pointer-coarse:hidden">{isMap ? "Drag or scroll to move around." : "Use the buttons, or the left and right arrow keys."}</span>
            <span className="hidden pointer-coarse:inline">{isMap ? "Drag to move around." : "Use the buttons, or swipe the drawing."}</span>
          </p>
        )}
      </div>
    </section>
  );
}

interface HiddenPart {
  index: number;
  box: Box;
  label: string;
}

function boxOf(group: SVGGElement): Box {
  const { x, y, width, height } = group.getBBox();
  return { x, y, w: width, h: height };
}

/**
 * The least scale to draw at: the usual one, or a smaller one that is still readable when that shows
 * everything new at once. A wide view draws larger, up to `largestScale`.
 */
function stageScale(view: HTMLElement, { whole }: Stage): number {
  const { w, h } = grow(whole, phone.margin);
  const largest = parseFloat(getComputedStyle(view).maxHeight);
  const fitting = Math.min(view.clientWidth / w, largest / h);
  return fitting >= phone.least ? Math.min(fitting, phone.usual) : phone.usual;
}

/** The first new part after the last one shown that is not fully in view, and where it is. */
function nextHidden(parts: Box[], last: number, seen: Box): HiddenPart | undefined {
  // What is larger than the view is shown piece by piece.
  const pieces = parts.flatMap((part) => cut(part, seen));
  const found = [...pieces.keys()]
    .map((i) => (last + 1 + i) % pieces.length)
    .find((index) => {
      const box = pieces[index];
      return box && !contains(grow(seen, 2), box);
    });
  const box = found === undefined ? undefined : pieces[found];
  if (found === undefined || !box) return undefined;
  const outside = [
    { by: box.x + box.w - seen.x - seen.w, label: "More to the right" },
    { by: seen.x - box.x, label: "More to the left" },
    { by: box.y + box.h - seen.y - seen.h, label: "More below" },
    { by: seen.y - box.y, label: "More above" },
  ];
  const { label } = outside.reduce((most, next) => (next.by > most.by ? next : most));
  return { index: found, box, label };
}

function cut(box: Box, { w, h }: Box): Box[] {
  const [columns, rows] = [Math.ceil(box.w / w), Math.ceil(box.h / h)];
  const size = { w: box.w / columns, h: box.h / rows };
  return Array.from({ length: columns * rows }, (_, i) => ({
    ...size,
    x: box.x + (i % columns) * size.w,
    y: box.y + Math.floor(i / columns) * size.h,
  }));
}

/** Later stages are hidden; earlier ones step back so the eye goes to what is new. */
function emphasis(stage: number, active: number, isMap: boolean): string {
  if (isMap || stage === active) return "opacity-100";
  return stage < active ? "opacity-65" : "invisible opacity-0";
}

interface ControlProps {
  children: ReactNode;
  onPress: () => void;
  isOff?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Stays focusable when it is off, so keyboard focus is not lost at either end. */
function Control({ children, onPress, isOff = false, ref }: ControlProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-disabled={isOff || undefined}
      onClick={isOff ? undefined : onPress}
      className="border-edge text-ink hover:border-focus aria-disabled:border-edge min-h-11 min-w-11 cursor-pointer rounded-lg border px-4 font-medium whitespace-nowrap transition-colors max-sm:px-3 max-sm:text-sm aria-disabled:cursor-default aria-disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Pieces({ pieces }: { pieces: Piece[] }) {
  return pieces.map((piece, i) =>
    "text" in piece ? (
      <text key={i} x={piece.x} y={piece.y} fontSize={piece.size} className={fills[piece.fill]}>
        {piece.text}
      </text>
    ) : (
      <path
        key={i}
        d={piece.d}
        strokeWidth={piece.width}
        strokeLinecap="round"
        className={`${piece.fill ? fills[piece.fill] : "fill-none"} ${piece.stroke ? strokes[piece.stroke] : ""}`}
      />
    ),
  );
}

"use client";

import { useCallback, useEffect, useEffectEvent, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { handDrawn } from "./font";
import { centre, contains, grow, union, type Box } from "./geometry";
import type { Colour } from "./palette";
import { phone } from "./phone";
import type { Board, Piece, Stage } from "./read-board";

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

const largestScale = 1.15;

interface Props {
  board: Board;
  /** Called when the learner goes on from the whole map, which follows the last stage. */
  onPassed?: (() => void) | undefined;
  /**
   * For a lesson with its own Previous, Next and arrow keys: they move the board. It shows no such buttons
   * and does not listen for keys. The drawing is lower and its words come right under it, so both show
   * above the lesson's buttons.
   */
  controls?: Ref<BoardControls>;
  /** Told each time one of them changes, for the buttons that show it. */
  onMoved?: (can: BoardMoves) => void;
}

export interface BoardMoves {
  /** False at the first stage. */
  canGoBack: boolean;
  /** False at the whole map after the last stage, unless there is an `onPassed`. */
  canGoOn: boolean;
}

export interface BoardControls {
  goOn: () => void;
  goBack: () => void;
  /** False at the first stage. */
  canGoBack: boolean;
  /** The box the board is drawn in, without its words. */
  drawing: () => HTMLElement | null;
}

/**
 * Shows a board stage by stage, then as a whole map. Buttons and the left and right arrow keys move
 * through it, or the lesson around it does with `controls`.
 */
export function BoardViewer({ board, onPassed, controls, onMoved }: Props) {
  const last = board.stages.length;
  const [stage, setStage] = useState(1);
  const [isMap, setIsMap] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const title = useRef<SVGGElement>(null);
  /** The camera of a stage would cut the title of the drawing. */
  const [isTitleCut, setTitleCut] = useState(false);
  /** Which new part the learner was last taken to, so that every one gets its turn. */
  const lastPart = useRef(0);
  const [hidden, setHidden] = useState<HiddenPart>();
  const detailId = useId();

  // The title comes first, with a line under it. The source follows.
  const titleEnd = board.always.findIndex((piece) => "d" in piece) + 1;
  const canGoBack = isMap || stage > 1;
  const canGoOn = !isMap || stage < last || onPassed !== undefined;

  function goOn() {
    if (!isMap && stage === last) setIsMap(true);
    else if (stage < last) {
      setIsMap(false);
      setStage(stage + 1);
    } else onPassed?.();
  }

  function goBack() {
    if (isMap) setIsMap(false);
    else if (stage > 1) setStage(stage - 1);
  }
  useImperativeHandle(controls, () => ({ goOn, goBack, canGoBack, drawing: () => scroller.current }));

  useEffect(() => {
    onMoved?.({ canGoBack, canGoOn });
    return () => onMoved?.({ canGoBack: false, canGoOn: true });
  }, [canGoBack, canGoOn, onMoved]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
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
  useEffect(() => {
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
    // Runs when the drawing is first measured, too.
    const observer = new ResizeObserver(() => {
      svg.style.minWidth = `${board.width * stageScale(view, current)}px`;
      const seen = viewBox(view, svg, board.width);
      const fits = ({ w, h }: Box) => w <= seen.w && h <= seen.h;
      const withTitle = union([boxOf(heading), current.whole]);
      lookAt(view, svg, board.width, fits(withTitle) ? withTitle : fits(current.whole) ? current.whole : current.focus);
      findHidden();
    });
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
    lookAt(scroller.current, drawing.current, board.width, hidden.box);
  }

  // Runs while a button that is about to go still has the focus, which would otherwise be lost.
  const keepFocus = useCallback(
    (button: HTMLButtonElement) => () => {
      if (button === document.activeElement) scroller.current?.focus({ preventScroll: true });
    },
    [],
  );

  const buttons = (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {!controls && (
        <>
          <Control onPress={goBack} isOff={!canGoBack}>
            Previous
          </Control>
          <Control onPress={goOn} isOff={!canGoOn}>
            Next
          </Control>
        </>
      )}
      <Control
        onPress={() => {
          setIsMap(!isMap);
        }}
        isPressed={isMap}
      >
        Whole map
      </Control>
      {hidden && !isMap && (
        <Control ref={keepFocus} onPress={showHidden}>
          {hidden.label}
        </Control>
      )}
    </div>
  );
  const caption = (
    <div aria-live="polite" className="mt-3 max-w-[60ch]">
      <p className="text-muted text-sm">{isMap ? "Whole map" : `${stage} of ${last}`}</p>
      <p className="font-medium">{isMap ? board.goal : current?.title}</p>
      {!isMap && <p>{current?.text}</p>}
      <p id={detailId} className="sr-only">
        {isMap ? board.stages.map(({ detail }) => detail).join(" ") : current?.detail}
      </p>
    </div>
  );

  return (
    <section aria-label={`Board: ${board.title}`}>
      <div
        ref={scroller}
        role="group"
        aria-label="Drawing"
        tabIndex={0}
        className={`bg-surface border-line overflow-auto scroll-smooth rounded-xl border ${controls ? "max-h-[50svh]" : "max-h-[60svh] sm:max-h-[72svh]"}`}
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
          className={`${handDrawn.className} mx-auto block w-full ${isMap ? (controls ? "max-h-[49svh]" : "max-h-[59svh] sm:max-h-[71svh]") : ""}`}
          style={{ maxWidth: board.width * largestScale, minWidth: isMap ? undefined : board.width * phone.usual }}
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
      {!controls && buttons}
      {caption}
      {controls && buttons}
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

/** The part of the drawing that shows, in board units. */
function viewBox(view: HTMLElement, svg: SVGSVGElement, boardWidth: number): Box {
  const { left, width } = svg.getBoundingClientRect();
  const scale = width / boardWidth;
  // A small board is centred in a wide view, so it can start to the right of it.
  const x = (view.getBoundingClientRect().left + view.clientLeft - left) / scale;
  return { x, y: view.scrollTop / scale, w: view.clientWidth / scale, h: view.clientHeight / scale };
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

function lookAt(view: HTMLElement, svg: SVGSVGElement, boardWidth: number, box: Box) {
  const scale = svg.getBoundingClientRect().width / boardWidth;
  const { x, y } = centre(box);
  view.scrollTo({ left: x * scale - view.clientWidth / 2, top: y * scale - view.clientHeight / 2 });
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
  isPressed?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Stays focusable when it is off, so keyboard focus is not lost at either end. */
function Control({ children, onPress, isOff = false, isPressed, ref }: ControlProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-disabled={isOff || undefined}
      aria-pressed={isPressed}
      onClick={isOff ? undefined : onPress}
      className="border-edge text-ink aria-pressed:bg-line min-h-11 cursor-pointer rounded-lg border px-4 font-medium transition-colors aria-disabled:cursor-default aria-disabled:opacity-50"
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

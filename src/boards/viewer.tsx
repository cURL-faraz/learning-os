"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { handDrawn } from "./font";
import type { Colour } from "./palette";
import type { Board, Piece } from "./read-board";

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

/** In a stage the drawing never gets smaller than this, so its 16-unit text stays at 12px or more. */
const readableScale = 0.75;
const largestScale = 1.15;

interface Props {
  board: Board;
  /** Called when the learner goes on from the whole map, which follows the last stage. */
  onPassed?: () => void;
}

/**
 * Shows a board stage by stage, then as a whole map. Buttons and the left and right arrow keys move
 * through it. A key press that moved the board is marked with preventDefault, so a lesson that
 * listens for the same keys can tell and stay where it is.
 */
export function BoardViewer({ board, onPassed }: Props) {
  const last = board.stages.length;
  const [stage, setStage] = useState(1);
  const [isMap, setIsMap] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const detailId = useId();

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

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
    if (event.key === "ArrowRight" && canGoOn) goOn();
    else if (event.key === "ArrowLeft" && canGoBack) goBack();
    else return;
    event.preventDefault();
  });
  // Added once: adding it again after each change would put it behind the listener of a lesson around it.
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      onKeyDown(event);
    };
    window.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
    };
  }, []);

  const focus = board.stages[stage - 1]?.focus;
  useEffect(() => {
    const view = scroller.current;
    if (!view || !focus || isMap) return;
    const look = () => {
      const scale = view.scrollWidth / board.width;
      view.scrollTo({
        left: (focus.x + focus.w / 2) * scale - view.clientWidth / 2,
        top: (focus.y + focus.h / 2) * scale - view.clientHeight / 2,
      });
    };
    look();
    const observer = new ResizeObserver(look);
    observer.observe(view);
    return () => {
      observer.disconnect();
    };
  }, [board.width, focus, isMap]);

  const current = board.stages[stage - 1];
  return (
    <section aria-label={`Board: ${board.title}`}>
      <div
        ref={scroller}
        role="group"
        aria-label="Drawing"
        tabIndex={0}
        className="bg-surface border-line max-h-[60svh] overflow-auto scroll-smooth rounded-xl border sm:max-h-[72svh]"
      >
        <svg
          viewBox={`0 0 ${board.width} ${board.height}`}
          role="img"
          aria-label={board.title}
          aria-describedby={detailId}
          className={`${handDrawn.className} mx-auto block w-full ${isMap ? "max-h-[59svh] sm:max-h-[71svh]" : ""}`}
          style={{ maxWidth: board.width * largestScale, minWidth: isMap ? undefined : board.width * readableScale }}
        >
          <Pieces pieces={board.always} />
          {board.stages.map(({ pieces }, i) => (
            <g key={i} data-stage={i + 1} className={`transition-opacity duration-500 ${look(i + 1, stage, isMap)}`}>
              <Pieces pieces={pieces} />
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Control onPress={goBack} isOff={!canGoBack}>
          Previous
        </Control>
        <Control onPress={goOn} isOff={!canGoOn}>
          Next
        </Control>
        <Control
          onPress={() => {
            setIsMap(!isMap);
          }}
          isPressed={isMap}
        >
          Whole map
        </Control>
      </div>
      <div aria-live="polite" className="mt-3 max-w-[60ch]">
        <p className="text-muted text-sm">{isMap ? "Whole map" : `${stage} of ${last}`}</p>
        <p className="font-medium">{isMap ? board.goal : current?.title}</p>
        {!isMap && <p>{current?.text}</p>}
        <p id={detailId} className="sr-only">
          {isMap ? board.stages.map(({ detail }) => detail).join(" ") : current?.detail}
        </p>
      </div>
    </section>
  );
}

/** Later stages are hidden; earlier ones step back so the eye goes to what is new. */
function look(stage: number, active: number, isMap: boolean): string {
  if (isMap || stage === active) return "opacity-100";
  return stage < active ? "opacity-65" : "invisible opacity-0";
}

interface ControlProps {
  children: ReactNode;
  onPress: () => void;
  isOff?: boolean;
  isPressed?: boolean;
}

/** Stays focusable when it is off, so keyboard focus is not lost at either end. */
function Control({ children, onPress, isOff = false, isPressed }: ControlProps) {
  return (
    <button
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

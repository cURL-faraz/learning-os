"use client";

import { useId, useState } from "react";
import { slabFaces } from "@/ui";

interface Props {
  titles: string[];
  step: number;
  /** The last step that was shown so far. */
  furthest: number;
  onPick: (step: number) => void;
}

/**
 * Where you are in the lesson. The titles stay folded, so that one step is all there is to read. On a
 * phone it leaves room for the marks' button, and what opens goes below both.
 */
export function StepRail({ titles, step, furthest, onPick }: Props) {
  const [isOpen, setOpen] = useState(false);
  const listId = useId();
  return (
    <nav
      aria-label="Steps"
      className="contents"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={() => { setOpen(!isOpen); }}
        className="group hover:text-focus flex min-h-11 max-w-full max-sm:max-w-[calc(100%-6.75rem)] cursor-pointer items-center gap-3 rounded transition-colors"
      >
        <Slabs total={titles.length} step={step} furthest={furthest} />
        <span className="shrink-0">
          Step {step + 1} of {titles.length}
        </span>
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0 fill-none stroke-current stroke-2 transition-transform group-aria-expanded:rotate-180">
          <path d="M2 4l4 4 4-4" />
        </svg>
      </button>
      <ol id={listId} hidden={!isOpen} className="bg-surface border-line order-1 w-full gap-x-6 rounded-xl border p-2 not-[[hidden]]:grid sm:grid-cols-2">
        {isOpen &&
          titles.map((title, index) => (
            <li key={title}>
              <button
                type="button"
                aria-current={index === step ? "step" : undefined}
                onClick={() => {
                  setOpen(false);
                  onPick(index);
                }}
                className="hover:bg-paper aria-[current=step]:bg-paper flex min-h-11 w-full cursor-pointer items-baseline gap-3 rounded-lg px-3 py-2 text-left aria-[current=step]:font-semibold"
              >
                <span className="text-muted min-w-6 shrink-0 text-right whitespace-nowrap tabular-nums">{index + 1}</span>
                <span dir="auto">{title}</span>
              </button>
            </li>
          ))}
      </ol>
    </nav>
  );
}

const UNIT = 13;
const SIDE = 0.9;
const GAP = 1.04;

/**
 * The same slabs as on Today, laid in one straight line. A step ahead that was seen before lies flat in
 * light green: it is not lost, and it does not look like a step behind you.
 */
function Slabs({ total, step, furthest }: Pick<Props, "step" | "furthest"> & { total: number }) {
  const pitch = 2 * GAP * Math.cos(Math.PI / 6) * UNIT;
  const width = total * pitch;
  return (
    <svg viewBox={`${-pitch / 2} -5 ${width} 18`} width={width} aria-hidden="true" className="min-w-0 shrink">
      {Array.from({ length: total }, (_, index) => {
        const look = index === step ? "now" : index < step ? "past" : index <= furthest ? "seen" : "ahead";
        const isAhead = look === "seen" || look === "ahead";
        const faces = slabFaces({ x: index * GAP, y: -index * GAP, side: SIDE, height: isAhead ? 0 : 0.25, unit: UNIT });
        if (isAhead) {
          return <polygon key={index} data-look={look} points={faces.top} className={look === "seen" ? "stroke-result fill-result-soft" : "stroke-edge fill-surface"} />;
        }
        return (
          <g key={index} data-look={look} className={look === "now" ? "fill-focus" : "fill-result"}>
            <polygon points={faces.top} />
            <polygon points={faces.left} className="opacity-70" />
            <polygon points={faces.right} className="opacity-45" />
          </g>
        );
      })}
    </svg>
  );
}

import type { NodeState } from "@/planner";
import { slabFaces } from "@/ui";

const SIDE = 42;
const icons: Record<NodeState, string> = {
  done: "M-7 0.5l5 5 9.5-10.5",
  started: "M-3.5-6.5v13l10-6.5z",
  next: "M-3.5-6.5v13l10-6.5z",
  open: "M-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  locked: "M-5.5-1h11v7.5h-11zM-3-1v-2.5a3 3 0 0 1 6 0V-1",
  coming: "M-6 0h.01M0 0h.01M6 0h.01",
  broken: "M0-6.5v7M0 5.5h.01",
};
const heights: Record<NodeState, number> = {
  done: 9,
  started: 18,
  next: 18,
  open: 9,
  locked: 4,
  coming: 0,
  broken: 4,
};
const looks: Record<NodeState, { slab: string; icon: string; isSolid?: boolean }> = {
  done: { slab: "fill-result", icon: "stroke-paper", isSolid: true },
  started: { slab: "fill-focus", icon: "stroke-on-focus fill-on-focus", isSolid: true },
  next: { slab: "fill-focus", icon: "stroke-on-focus fill-on-focus", isSolid: true },
  open: { slab: "fill-surface stroke-focus", icon: "stroke-focus" },
  locked: { slab: "fill-surface stroke-edge", icon: "stroke-muted" },
  coming: { slab: "fill-paper stroke-edge", icon: "stroke-muted" },
  broken: { slab: "fill-surface stroke-boundary", icon: "stroke-boundary" },
};
const states = Object.keys(looks) as NodeState[];

/** Every slab once. The path has more than a hundred, and each one only refers to these. */
export function SlabSymbols() {
  return (
    <svg className="absolute size-0" aria-hidden="true">
      <defs>
        {states.map((state) => {
          const { slab, icon, isSolid } = looks[state];
          const height = heights[state];
          const { top, left, right } = slabFaces({ x: -0.5, y: -0.5, side: 1, height: height / SIDE, unit: SIDE });
          return (
            <symbol key={state} id={`slab-${state}`} viewBox="-40 -44 80 70">
              <g
                className={slab}
                strokeWidth={isSolid ? 0 : 1.4}
                strokeLinejoin="round"
                strokeDasharray={state === "coming" ? "4 4" : undefined}
              >
                {/* The side faces are see-through, and the path runs under the slab. */}
                {isSolid && [left, right].map((face) => <polygon key={face} points={face} className="fill-paper" />)}
                {height > 0 && <polygon points={left} className={isSolid ? "opacity-70" : ""} />}
                {height > 0 && <polygon points={right} className={isSolid ? "opacity-45" : ""} />}
                <polygon points={top} />
              </g>
              <path
                d={icons[state]}
                transform={`translate(0 ${-height})`}
                className={icon}
                fill="none"
                strokeWidth={state === "coming" ? 3 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </symbol>
          );
        })}
      </defs>
    </svg>
  );
}

export function Slab({ state, className = "" }: { state: NodeState; className?: string }) {
  return (
    <svg viewBox="-40 -44 80 70" className={className} aria-hidden="true">
      <use href={`#slab-${state}`} x="-40" y="-44" width="80" height="70" />
    </svg>
  );
}

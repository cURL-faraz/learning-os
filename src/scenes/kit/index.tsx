import type { ReactNode } from "react";
import { blockFaces, project, type FloorPoint } from "@/ui";

// The isometric parts of scenes. They go inside one <svg>, far things first, and share one floor.

/** Pixels in one floor unit. */
export const UNIT = 30;

/** Colours that only tell neighbours apart. Whole class names, so Tailwind finds them. */
export const pieceColours = [
  { front: "fill-piece-1 bg-piece-1", side: "fill-piece-1-side bg-piece-1-side", edge: "stroke-piece-1-side border-piece-1-side" },
  { front: "fill-piece-2 bg-piece-2", side: "fill-piece-2-side bg-piece-2-side", edge: "stroke-piece-2-side border-piece-2-side" },
  { front: "fill-piece-3 bg-piece-3", side: "fill-piece-3-side bg-piece-3-side", edge: "stroke-piece-3-side border-piece-3-side" },
  { front: "fill-piece-4 bg-piece-4", side: "fill-piece-4-side bg-piece-4-side", edge: "stroke-piece-4-side border-piece-4-side" },
] as const;
export type PieceColour = (typeof pieceColours)[number];

interface Area {
  x: number;
  y: number;
  width: number;
  depth: number;
}

/** The part of the floor that things stand on. */
export function Floor(area: Area) {
  const { top } = blockFaces({ ...area, height: 0, unit: UNIT });
  return <polygon points={top} className="fill-surface stroke-line" strokeWidth="1.25" strokeLinejoin="round" />;
}

interface BlockProps extends Area {
  height: number;
  colour: PieceColour;
  /** The side towards the reader that carries the writing: the left one or the right one. */
  front: "left" | "right";
}

export function Block({ colour, front, ...block }: BlockProps) {
  const faces = blockFaces({ ...block, unit: UNIT });
  return (
    <g strokeWidth="1" strokeLinejoin="round" className={colour.edge}>
      {/* The top is see-through, and other things may stand behind it. */}
      <polygon points={faces.top} className="fill-paper" />
      <polygon points={faces.top} className={`${colour.side} [fill-opacity:0.55]`} />
      <polygon points={front === "left" ? faces.right : faces.left} className={colour.side} />
      <polygon points={faces[front]} className={colour.front} />
    </g>
  );
}

/** Carries what is in it to a place on the floor, and slides there when the place changes. */
export function MovingItem({ to, children }: { to: FloorPoint; children: ReactNode }) {
  const { x, y } = project(UNIT, to);
  return (
    <g className="transition-transform duration-300 ease-out" style={{ transform: `translate(${x}px, ${y}px)` }}>
      {children}
    </g>
  );
}

/** A line that connects two places, in an arc above them. */
export function Cable({ from, to }: { from: FloorPoint; to: FloorPoint }) {
  const [a, b] = [project(UNIT, from), project(UNIT, to)];
  return (
    <g className="stroke-ink fill-ink">
      <path d={`M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${Math.min(a.y, b.y) - 22} ${b.x} ${b.y}`} fill="none" strokeWidth="1.75" />
      <circle cx={a.x} cy={a.y} r="2.5" />
      <circle cx={b.x} cy={b.y} r="2.5" />
    </g>
  );
}

/** Upright words that start at a place and run on in the reading direction. */
export function Label({ at, children }: { at: FloorPoint; children: ReactNode }) {
  const { x, y } = project(UNIT, at);
  return (
    <text x={x} y={y} strokeWidth="4" strokeLinejoin="round" className="fill-ink stroke-paper font-mono text-sm font-medium [paint-order:stroke]">
      {children}
    </text>
  );
}

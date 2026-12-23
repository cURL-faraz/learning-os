import rough from "roughjs";
import type { Options } from "roughjs/bin/core";
import type { Mark } from "./draw";
import { segments, type Box, type Point } from "./geometry";

// Draws marks the way Excalidraw does, with its options for a "medium" line, so a board looks the
// same in the app and in the editor. See THIRD_PARTY_NOTICES.md.
const generator = rough.generator();
const cornerRadius = 16;
const headLength = 15;
const headAngle = (25 * Math.PI) / 180;

/** Path data for a mark's outline or area, by what it is painted with. */
export interface Path {
  d: string;
  paint: "stroke" | "fill";
}

/** A fixed seed per element: the same board always wobbles the same way. */
export function seedOf(id: string): number {
  let hash = 0x811c9dc5;
  for (const character of id) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return (hash % 0x7ffffffe) + 1;
}

/**
 * The seed a mark is drawn with, here and in the Excalidraw file. Some seeds cut a corner off an
 * ellipse, so a large one takes the steadiest of a few.
 */
export function seedFor(mark: Mark): number {
  const seed = seedOf(mark.id);
  if (mark.type !== "ellipse" || mark.box.h < 40) return seed;
  const tries = Array.from({ length: 12 }, (_, i) => ({ seed: seed + i, wobble: wobbleOf(mark.box, seed + i) }));
  return tries.reduce((best, next) => (next.wobble < best.wobble ? next : best)).seed;
}

/** How far a drawn ellipse strays from the true one. */
function wobbleOf({ w, h }: Box, seed: number): number {
  const drawn = generator.ellipse(0, 0, w, h, { seed, roughness: 1, strokeWidth: 2, preserveVertices: true, curveFitting: 1 });
  let [worst, x, y] = [0, 0, 0];
  for (const { op, data } of drawn.sets.flatMap(({ ops }) => ops)) {
    const [a = 0, b = 0, c = 0, d = 0, endX = a, endY = b] = data;
    if (op === "bcurveTo") {
      const middle = { x: (x + 3 * a + 3 * c + endX) / 8, y: (y + 3 * b + 3 * d + endY) / 8 };
      worst = Math.max(worst, Math.abs(Math.hypot(middle.x / (w / 2), middle.y / (h / 2)) - 1));
    }
    [x, y] = [endX, endY];
  }
  return worst;
}

function radiusOf({ w, h }: Pick<Box, "w" | "h">): number {
  return Math.min(Math.min(w, h) * 0.25, 32);
}

export function sketch(mark: Exclude<Mark, { type: "text" }>, gap?: Box): Path[] {
  switch (mark.type) {
    case "rectangle":
      return rectangle(mark);
    case "ellipse": {
      const { x, y, w, h } = mark.box;
      return trace(generator.ellipse(x + w / 2, y + h / 2, w, h, { ...options(mark, w, h), curveFitting: 1 }));
    }
    case "diamond":
      return trace(generator.path(diamond(mark.box), { ...options(mark, mark.box.w, mark.box.h), preserveVertices: true }));
    case "line":
      return trace(generator.linearPath(mark.points.map(({ x, y }) => [x, y]), options(mark, 100, 100)));
    case "arrow":
      return arrow(mark, gap);
  }
}

function options(mark: Exclude<Mark, { type: "text" }>, w: number, h: number): Options {
  const isLarge = Math.min(w, h) >= 20 && Math.max(w, h) >= 50;
  return {
    seed: seedFor(mark),
    strokeWidth: mark.strokeWidth,
    roughness: isLarge || (mark.type === "rectangle" && Math.min(w, h) >= 15) ? 1 : Math.max(w, h) < 10 ? 1 / 3 : 0.5,
    preserveVertices: true,
    stroke: mark.stroke ?? "none",
    ...(mark.fill && { fill: mark.fill, fillStyle: "solid" }),
  };
}

function trace(drawable: ReturnType<typeof generator.path>): Path[] {
  return drawable.sets.flatMap((set): Path[] => {
    if (set.type === "path" && drawable.options.stroke === "none") return [];
    const d = generator.opsToPath(set, 1).trim().replace(/(\d)\.0(?=\D|$)/g, "$1").replaceAll(", ", ",");
    return [{ d, paint: set.type === "path" ? "stroke" : "fill" }];
  });
}

function rectangle(mark: Extract<Mark, { type: "rectangle" }>): Path[] {
  const { x, y, w, h } = mark.box;
  const drawn = options(mark, w, h);
  if (!mark.isRound) return trace(generator.rectangle(x, y, w, h, drawn));
  const r = radiusOf(mark.box);
  const [far, low] = [x + w, y + h];
  const outline = `M ${x + r} ${y} L ${far - r} ${y} Q ${far} ${y}, ${far} ${y + r} L ${far} ${low - r} Q ${far} ${low}, ${far - r} ${low} L ${x + r} ${low} Q ${x} ${low}, ${x} ${low - r} L ${x} ${y + r} Q ${x} ${y}, ${x + r} ${y}`;
  return trace(generator.path(outline, drawn));
}

function diamond({ x, y, w, h }: Box): string {
  const [middle, level, far, low] = [x + w / 2, y + h / 2, x + w, y + h];
  const [a, b] = [w / 8, h / 8];
  return `M ${middle + a} ${y + b} L ${far - a} ${level - b} C ${far} ${level}, ${far} ${level}, ${far - a} ${level + b} L ${middle + a} ${low - b} C ${middle} ${low}, ${middle} ${low}, ${middle - a} ${low - b} L ${x + a} ${level + b} C ${x} ${level}, ${x} ${level}, ${x + a} ${level - b} L ${middle - a} ${y + b} C ${middle} ${y}, ${middle} ${y}, ${middle + a} ${y + b}`;
}

/** The line is left open where the label stands, as Excalidraw does. */
function arrow(mark: Extract<Mark, { type: "arrow" }>, gap?: Box): Path[] {
  const { points } = mark;
  const middle = points.length / 2;
  const [a, b] = [points[middle - 1], points[middle]];
  const pieces = gap && a && b
    ? [
        [...points.slice(0, middle), towards(gap, a, b)],
        [towards(gap, b, a), ...points.slice(middle)],
      ]
    : [points];
  const drawn = options(mark, 100, 100);
  const lines = pieces.flatMap((piece, i) => trace(generator.path(roundedLine(piece), { ...drawn, seed: seedOf(mark.id) + i })));
  const [before, tip] = points.slice(-2);
  if (!before || !tip) return lines;
  const angle = Math.atan2(before.y - tip.y, before.x - tip.x);
  const corner = (turn: number): [number, number] => [
    tip.x + Math.cos(angle + turn) * headLength,
    tip.y + Math.sin(angle + turn) * headLength,
  ];
  const head = generator.polygon([[tip.x, tip.y], corner(headAngle), corner(-headAngle)], {
    ...drawn,
    ...(mark.stroke && { fill: mark.stroke }),
    fillStyle: "solid",
    roughness: 0.4,
  });
  return [...lines, ...trace(head)];
}

/** The point where a line coming from `from` reaches the space around the label. */
function towards({ x, y, w, h }: Box, from: Point, to: Point): Point {
  const [padX, padY] = [6, 2];
  if (from.y === to.y) return { x: from.x < to.x ? x - padX : x + w + padX, y: from.y };
  return { x: from.x, y: from.y < to.y ? y - padY : y + h + padY };
}

function roundedLine(points: Point[]): string {
  const corners = points.filter((point, i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    return !before || !after || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
  });
  const parts = segments(corners);
  return parts
    .map(([from, to], i) => {
      const next = parts[i + 1]?.[1];
      const start = i ? "" : `M ${from.x} ${from.y} `;
      if (!next) return `${start}L ${to.x} ${to.y}`;
      const radius = Math.min(cornerRadius, distance(from, to) / 2, distance(to, next) / 2);
      const [enter, leave] = [along(to, from, radius), along(to, next, radius)];
      return `${start}L ${enter.x} ${enter.y} Q ${to.x} ${to.y}, ${leave.x} ${leave.y}`;
    })
    .join(" ");
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function along(from: Point, to: Point, by: number): Point {
  const length = distance(from, to) || 1;
  return { x: from.x + ((to.x - from.x) / length) * by, y: from.y + ((to.y - from.y) / length) * by };
}

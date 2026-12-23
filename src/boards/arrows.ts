import type { Arrow } from "./description";
import { bottom, centre, grow, overlaps, right, segments, span, type Box, type Point } from "./geometry";
import { capHeight, type PlacedArrow, type PlacedFrame, type PlacedShape, type TextBlock } from "./arrange";

type Side = "left" | "right" | "top" | "bottom";
const sides: Side[] = ["right", "bottom", "left", "top"];
const outward: Record<Side, Point> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } };
const isLevel = (side: Side) => side === "left" || side === "right";

/** The space Excalidraw keeps between a shape and an arrow bound to it. */
const arrowGap = 5;
/** The shortest piece of line that may show on either side of a label. */
const stub = 20;

interface Request {
  arrows: { arrow: Arrow; label: TextBlock }[];
  shapes: PlacedShape[];
  frames: PlacedFrame[];
  lanes: { x: number[]; y: number[] };
}

/** A path with the sides it leaves and enters by. */
interface Way {
  points: Point[];
  leave: Side;
  enter: Side;
}

interface Candidate {
  points: Point[];
  label: Box;
  cost: number;
}

/**
 * Finds a path of horizontal and vertical parts for every arrow. Each tries all sensible paths and
 * takes the cheapest: short, few bends, clear of shapes, labels, frame titles and other arrows.
 * Nothing is refused here. If no clean path exists, the checker says so.
 */
export function routeArrows({ arrows, shapes, frames, lanes }: Request): { arrows: PlacedArrow[]; cost: number } {
  const shapeOf = (id: string) => shapes.find((shape) => shape.id === id);
  const distance = ({ from, to }: Arrow) => {
    const [a, b] = [shapeOf(from), shapeOf(to)].map((shape) => shape && centre(shape.box));
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const jobs = arrows.flatMap(({ arrow, label }) => {
    const [from, to] = [shapeOf(arrow.from), shapeOf(arrow.to)];
    if (!from || !to) return [];
    const isPaired = arrows.some(({ arrow: other }) => other.from === arrow.to && other.to === arrow.from);
    const options = paths(from, to, lanes)
      .map((points) => ({ points, cost: pathCost(points, arrow, shapes, frames, isPaired) }))
      .sort((a, b) => a.cost - b.cost);
    return [{ arrow, label, options }];
  });
  const order = [...jobs].sort((a, b) => distance(a.arrow) - distance(b.arrow));
  const chosen = new Map<Arrow, Candidate>();
  // Later arrows can block earlier ones, so everyone gets to choose again.
  for (let round = 0; round < 4; round++) {
    for (const { arrow, label, options } of order) {
      const others = [...chosen].filter(([other]) => other !== arrow).map(([, candidate]) => candidate);
      let best: Candidate | undefined;
      for (const { points, cost } of options) {
        // Options come cheapest first, and other arrows can only add to the cost.
        if (best && cost >= best.cost) break;
        const base = cost + conflictCost(points, others);
        if (best && base >= best.cost) continue;
        const candidate = withLabel(points, base, label, shapes, frames, others);
        if (!best || candidate.cost < best.cost) best = candidate;
      }
      if (best) chosen.set(arrow, best);
    }
  }
  const routed = jobs.flatMap(({ arrow, label }) => {
    const candidate = chosen.get(arrow);
    if (!candidate) return [];
    const { name, from, to, stage } = arrow;
    return [{ id: arrow.id, name, from, to, stage, points: candidate.points, label: { ...label, x: candidate.label.x, y: candidate.label.y } }];
  });
  return { arrows: routed, cost: [...chosen.values()].reduce((sum, { cost }) => sum + cost, 0) };
}

/** Where an arrow may touch a shape: a point just outside its real outline, at `along` on that side. */
function port({ kind, box }: PlacedShape, side: Side, along: number): Point {
  const middle = centre(box);
  const [half, depth, offset] = isLevel(side)
    ? [box.h / 2, box.w / 2, along - middle.y]
    : [box.w / 2, box.h / 2, along - middle.x];
  const part = Math.min(1, Math.abs(offset) / half);
  let reach = depth;
  if (kind === "agent") reach = depth * Math.sqrt(1 - part ** 2);
  else if (kind === "decision") reach = depth * (1 - part);
  else if (kind === "store" && !isLevel(side)) reach = depth - capHeight * (1 - Math.sqrt(1 - part ** 2));
  const away = reach + arrowGap;
  return isLevel(side)
    ? { x: middle.x + outward[side].x * away, y: along }
    : { x: along, y: middle.y + outward[side].y * away };
}

function* pathsBetween(from: PlacedShape, to: PlacedShape, lanes: Request["lanes"]): Generator<Way> {
  yield* straight(from, to);
  const at = (shape: PlacedShape, side: Side, part: number) => {
    const { x, y, w, h } = shape.box;
    return port(shape, side, isLevel(side) ? y + h * part : x + w * part);
  };
  for (const leave of sides) {
    for (const enter of sides) {
      const way = (points: Point[]): Way => ({ points, leave, enter });
      for (const [one, two] of [[0.5, 0.5], [0.5, 0.25], [0.5, 0.75], [0.25, 0.5], [0.75, 0.5], [0.25, 0.25], [0.75, 0.75]] as const) {
        const [p, q] = [at(from, leave, one), at(to, enter, two)];
        if (isLevel(leave) && isLevel(enter)) {
          for (const x of lanes.x) yield way([p, { x, y: p.y }, { x, y: q.y }, q]);
        } else if (!isLevel(leave) && !isLevel(enter)) {
          for (const y of lanes.y) yield way([p, { x: p.x, y }, { x: q.x, y }, q]);
        } else yield way([p, isLevel(leave) ? { x: q.x, y: p.y } : { x: p.x, y: q.y }, q]);
        if (one !== 0.5 || two !== 0.5) continue;
        for (const x of lanes.x) {
          for (const y of lanes.y) {
            if (isLevel(leave) && !isLevel(enter)) yield way([p, { x, y: p.y }, { x, y }, { x: q.x, y }, q]);
            else if (!isLevel(leave) && isLevel(enter)) yield way([p, { x: p.x, y }, { x, y }, { x, y: q.y }, q]);
            else if (isLevel(leave)) {
              for (const x2 of lanes.x) yield way([p, { x, y: p.y }, { x, y }, { x: x2, y }, { x: x2, y: q.y }, q]);
            } else {
              for (const y2 of lanes.y) yield way([p, { x: p.x, y }, { x, y }, { x, y: y2 }, { x: q.x, y: y2 }, q]);
            }
          }
        }
      }
    }
  }
}

function* straight(from: PlacedShape, to: PlacedShape): Generator<Way> {
  const [a, b] = [from.box, to.box];
  for (const [low, high, isAcross] of [
    [Math.max(a.y, b.y) + 10, Math.min(bottom(a), bottom(b)) - 10, true],
    [Math.max(a.x, b.x) + 10, Math.min(right(a), right(b)) - 10, false],
  ] as const) {
    if (low > high) continue;
    const isAfter = isAcross ? a.x < b.x : a.y < b.y;
    const [leave, enter]: [Side, Side] = isAcross
      ? isAfter ? ["right", "left"] : ["left", "right"]
      : isAfter ? ["bottom", "top"] : ["top", "bottom"];
    const middles = [centre(a), centre(b)].map((point) => (isAcross ? point.y : point.x)).filter((at) => at >= low && at <= high);
    for (const along of [...middles, ...[0.5, 0.25, 0.75, 0.1, 0.9].map((part) => low + (high - low) * part)]) {
      yield { points: [port(from, leave, along), port(to, enter, along)], leave, enter };
    }
  }
}

function paths(from: PlacedShape, to: PlacedShape, lanes: Request["lanes"]): Point[][] {
  return [...pathsBetween(from, to, lanes)].filter((way) => isSensible(way, from, to)).map(({ points }) => points);
}

/** Leaves outward, arrives inward with room for the head, never doubles back, and stays out of its own two shapes. */
function isSensible({ points, leave, enter }: Way, from: PlacedShape, to: PlacedShape): boolean {
  const parts = segments(points);
  const last = parts.length - 1;
  let before: Point | undefined;
  for (const [i, [a, b]] of parts.entries()) {
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (length < (i === last ? 24 : 16)) return false;
    const heading = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
    if (before && heading.x * before.x + heading.y * before.y !== 0) return false;
    if (i === 0 && (heading.x !== outward[leave].x || heading.y !== outward[leave].y)) return false;
    if (i === last && (heading.x !== -outward[enter].x || heading.y !== -outward[enter].y)) return false;
    before = heading;
    const line = span(a, b);
    if ((i > 0 && overlaps(line, grow(from.box, 12))) || (i < last && overlaps(line, grow(to.box, 12)))) return false;
  }
  return true;
}

/** What a path costs by itself. */
function pathCost(points: Point[], arrow: Arrow, shapes: PlacedShape[], frames: PlacedFrame[], isPaired: boolean): number {
  const parts = segments(points);
  let cost = 90 * (points.length - 2);
  for (const [a, b] of parts) {
    const line = span(a, b);
    cost += line.w + line.h;
    for (const { id, box } of shapes) {
      if (id !== arrow.from && id !== arrow.to && overlaps(line, grow(box, 12))) cost += 100_000;
    }
    for (const { box, title } of frames) {
      if (overlaps(line, grow(title, 6))) cost += 100_000;
      if (runsAlong(line, box, 22)) cost += 400;
    }
  }
  // Arrows that touch a shape at its middle look intended.
  for (const [point, id] of [[points[0], arrow.from], [points.at(-1), arrow.to]] as const) {
    const box = shapes.find((shape) => shape.id === id)?.box;
    if (!box || !point) continue;
    const middle = centre(box);
    const offset = Math.min(Math.abs(point.x - middle.x), Math.abs(point.y - middle.y));
    // Two arrows between the same shapes look intended side by side.
    cost += isPaired ? (offset < 20 ? 300 : 0) : offset * 1.5;
  }
  return cost;
}

/** What a path costs because of the arrows already there. */
function conflictCost(points: Point[], others: Candidate[]): number {
  let cost = 0;
  for (const [a, b] of segments(points)) {
    const line = span(a, b);
    for (const other of others) {
      if (overlaps(line, grow(other.label, 8))) cost += 20_000;
      for (const [c, d] of segments(other.points)) {
        const theirs = span(c, d);
        const isParallel = (line.w === 0) === (theirs.w === 0);
        if (overlaps(grow(line, 1), grow(theirs, 1))) cost += isParallel ? 3000 : 500;
        else if (isParallel && overlaps(grow(line, 9), grow(theirs, 9))) cost += 600;
      }
    }
  }
  return cost;
}

/** Whether a line follows one of a box's edges closely enough to be read as part of it. */
function runsAlong(line: Box, box: Box, near: number): boolean {
  const isUpright = line.w === 0;
  const edges = isUpright ? [box.x, right(box)] : [box.y, bottom(box)];
  const isBeside = isUpright ? line.y < bottom(box) && box.y < bottom(line) : line.x < right(box) && box.x < right(line);
  return isBeside && line.w + line.h > 0 && edges.some((edge) => Math.abs((isUpright ? line.x : line.y) - edge) < near);
}

/** Picks the place on the path where the label is clearest: the middle of a part if possible. */
function withLabel(points: Point[], base: number, size: TextBlock, shapes: PlacedShape[], frames: PlacedFrame[], others: Candidate[]): Candidate {
  let best: Candidate | undefined;
  for (const [i, [a, b]] of segments(points).entries()) {
    const [length, own] = a.y === b.y ? [Math.abs(a.x - b.x), size.w] : [Math.abs(a.y - b.y), size.h];
    const spare = length / 2 - own / 2 - stub;
    for (const slide of spare > 0 ? [0, -0.5, 0.5, -1, 1] : [0]) {
      const part = 0.5 + (slide * spare) / length;
      const at = { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
      const label = { x: at.x - size.w / 2, y: at.y - size.h / 2, w: size.w, h: size.h };
      let cost = base + Math.abs(slide) * 30;
      if (spare < 0) cost += 30_000 - spare;
      for (const { box } of shapes) if (overlaps(grow(label, 6), box)) cost += 50_000;
      for (const { box, title } of frames) {
        if (overlaps(grow(label, 4), title)) cost += 50_000;
        if (crossesEdge(grow(label, 7), box)) cost += 5000;
      }
      for (const other of others) {
        if (overlaps(grow(label, 8), other.label)) cost += 40_000;
        if (segments(other.points).some(([c, d]) => overlaps(grow(label, 6), span(c, d)))) cost += 20_000;
      }
      if (segments(points).some(([c, d], j) => j !== i && overlaps(grow(label, 4), span(c, d)))) cost += 10_000;
      if (!best || cost < best.cost) best = { points: centreOn(points, i, slide === 0 ? undefined : at, own), label, cost };
    }
  }
  return best ?? { points, label: { x: 0, y: 0, w: 0, h: 0 }, cost: Infinity };
}

export function crossesEdge(inner: Box, box: Box): boolean {
  const { x, y, w, h } = box;
  return [
    { x, y, w, h: 0 },
    { x, y: y + h, w, h: 0 },
    { x, y, w: 0, h },
    { x: x + w, y, w: 0, h },
  ].some((edge) => overlaps(inner, edge));
}

/**
 * Excalidraw puts an arrow's label at the middle of its middle part. Extra points along the path
 * make that the place of our label, without changing the line. `at` is only given when the label is
 * not in the middle of part `i`.
 */
function centreOn(points: Point[], i: number, at: Point | undefined, length: number): Point[] {
  const [a, b] = [points[i], points[i + 1]];
  const missing = points.length - 2 - 2 * i;
  if (!a || !b || (!at && missing === 0)) return points;
  const way = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
  const middle = at ?? centre(span(a, b));
  const reach = length / 2 + 8;
  const near = { x: middle.x - way.x * reach, y: middle.y - way.y * reach };
  const far = { x: middle.x + way.x * reach, y: middle.y + way.y * reach };
  return [...points.slice(0, i + 1), ...spread(a, near, Math.max(0, missing)), far, ...spread(far, b, Math.max(0, -missing)).slice(0, -1), ...points.slice(i + 1)];
}

/** The end of a line, after `extra` more points on the way there. */
function spread(from: Point, to: Point, extra: number): Point[] {
  return Array.from({ length: extra + 1 }, (_, k) => {
    const part = (k + 1) / (extra + 1);
    return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
  });
}

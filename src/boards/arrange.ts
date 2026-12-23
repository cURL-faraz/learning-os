import type { Arrow, Description, Frame, Shape } from "./description";
import { bottom, centre, right, union, type Box, type Point } from "./geometry";
import { lineHeight, measure, wrap } from "./measure";
import type { Colour } from "./palette";
import { routeArrows } from "./arrows";

export interface TextBlock extends Box {
  lines: string[];
  size: number;
  align: "left" | "center";
  colour: Colour;
}

export interface Tile {
  box: Box;
  /** A column of dots when there is no text. */
  text?: TextBlock;
  isFollowed: boolean;
}

export interface PlacedShape {
  id: string;
  kind: Shape["kind"];
  stage: number;
  box: Box;
  title: TextBlock;
  bullets?: TextBlock;
  tiles: Tile[];
}

export interface PlacedFrame {
  id: string;
  kind: Frame["kind"];
  stage: number;
  box: Box;
  title: TextBlock;
  around: string[];
}

export interface PlacedArrow {
  /** Only when the author gave one, to name the arrow in a stage. */
  id?: string | undefined;
  name: string;
  from: string;
  to: string;
  stage: number;
  /** Horizontal and vertical parts. The label sits in the middle of the middle one. */
  points: Point[];
  label: TextBlock;
}

/** Every element of a board with its place, in board units. */
export interface Layout {
  id: string;
  title: string;
  width: number;
  height: number;
  goal: TextBlock;
  source?: TextBlock;
  stages: { title: string; text: string; show: string[] }[];
  shapes: PlacedShape[];
  frames: PlacedFrame[];
  arrows: PlacedArrow[];
}

const margin = 36;
/** Narrow enough that two neighbours fit on a phone. */
const bulletWidth = 155;
const framePad = 26;
const frameTop = 54;
/** How far the cap of a store rises from its edge to its middle. */
export const capHeight = 9;
export const frameColour = { system: "boundary", loop: "loop", monitoring: "monitor" } as const;

export function layOut(description: Description): Layout {
  const { columns, rows, frames, arrows } = description;
  const labels = arrows.map((arrow) => textBlock(wrap(arrow.label, 16, 125), 16, "center"));
  const labelled = arrows.map((arrow, i) => ({ arrow, label: labels[i] ?? textBlock([], 16, "center") }));
  const drafts = description.shapes.map((shape) => ({ shape, draft: draftOf(shape) }));
  makeRoomForSideBySideArrows(drafts, labelled);

  const across = tracks(columns, drafts.map(({ shape, draft }) => ({ from: shape.cells.left, to: shape.cells.right, size: draft.w })));
  const down = tracks(rows, drafts.map(({ shape, draft }) => ({ from: shape.cells.top, to: shape.cells.bottom, size: draft.h })));
  const members = (frame: Frame) => drafts.filter(({ shape }) => frame.around.includes(shape.id)).map(({ shape }) => shape.cells);
  const pads = frames.map((frame) => padding(frame, frames, members));

  const slack = (track: number[], at: number, size: number) => ((track[at] ?? size) - size) / 2;
  const gap = (axis: "x" | "y", i: number) => {
    const [track, before, after, first, last, size] =
      axis === "x"
        ? ([across, "right", "left", "left", "right", "w"] as const)
        : ([down, "bottom", "top", "top", "bottom", "h"] as const);
    const closing = Math.max(0, ...frames.map((frame, f) => (Math.max(...members(frame).map((c) => c[last])) === i ? (pads[f]?.[before] ?? 0) : 0)));
    const opening = Math.max(0, ...frames.map((frame, f) => (Math.min(...members(frame).map((c) => c[first])) === i + 1 ? (pads[f]?.[after] ?? 0) : 0)));
    const edges = closing + opening;
    let room = edges ? edges + (closing && opening ? 30 : 34) : axis === "x" ? 64 : 48;
    for (const { arrow, label } of labelled) {
      const [a, b] = [arrow.from, arrow.to]
        .map((id) => drafts.find(({ shape }) => shape.id === id))
        .sort((one, two) => (one?.shape.cells[first] ?? 0) - (two?.shape.cells[first] ?? 0));
      if (a?.shape.cells[last] !== i || b?.shape.cells[first] !== i + 1 || !isInLine(a.shape, b.shape, axis)) continue;
      const [spareA, spareB] = [slack(track, i, a.draft[size]), slack(track, i + 1, b.draft[size])];
      const length = axis === "x" ? label.w + 68 : label.h + 58;
      // A label also has to fit beside the edge of a frame, not on it.
      const beside = edges ? edges + (axis === "x" ? label.w + 48 : label.h + 34) - (closing ? 0 : spareA) - (opening ? 0 : spareB) : 0;
      room = Math.max(room, length - spareA - spareB, beside);
    }
    return room;
  };
  const xs = positions(across, (i) => gap("x", i));
  const ys = positions(down, (i) => gap("y", i));
  const cellBox = ({ left, right: end, top, bottom: low }: Shape["cells"]): Box => {
    const [x, y] = [xs[left] ?? 0, ys[top] ?? 0];
    return { x, y, w: (xs[end] ?? 0) + (across[end] ?? 0) - x, h: (ys[low] ?? 0) + (down[low] ?? 0) - y };
  };

  const shapes = drafts.map(({ shape, draft }) => {
    const middle = centre(cellBox(shape.cells));
    return moveShape(draft, Math.round(middle.x - draft.w / 2), Math.round(middle.y - draft.h / 2));
  });
  const placedFrames = frames.map((frame, i): PlacedFrame => {
    const inner = union(members(frame).map(cellBox));
    const pad = pads[i] ?? { left: 0, right: 0, top: 0, bottom: 0 };
    const box = { x: inner.x - pad.left, y: inner.y - pad.top, w: inner.w + pad.left + pad.right, h: inner.h + pad.top + pad.bottom };
    const title = textBlock([frame.title], 20, "left", frameColour[frame.kind]);
    return { id: frame.id, kind: frame.kind, stage: frame.stage, around: frame.around, box, title: { ...title, x: box.x + 20, y: box.y + 14 } };
  });

  const extent = union([...shapes.map(({ box }) => box), ...placedFrames.map(({ box }) => box)]);
  // Paths run in the gaps and around the outside; the last ones pass just above a row, inside its frame.
  const ways = { x: lanes(xs, across, extent.x, right(extent)), y: [...lanes(ys, down, extent.y, bottom(extent)), ...ys.map((y) => y - 30)] };
  const route = (around: PlacedFrame[]) => ({ frames: around, ...routeArrows({ arrows: labelled, shapes, frames: around, lanes: ways }) });
  // A frame's title stands on the left, unless that sends an arrow on a detour.
  let best = route(placedFrames);
  for (const { id } of placedFrames) {
    const moved = best.frames.map((frame) => (frame.id === id ? { ...frame, title: { ...frame.title, x: right(frame.box) - 20 - frame.title.w } } : frame));
    const other = route(moved);
    if (other.cost < best.cost - 50) best = other;
  }
  return finish(description, shapes, best.frames, best.arrows);
}

/** Puts the goal line on top and the source below, then moves everything so the board starts at 0. */
function finish(description: Description, shapes: PlacedShape[], frames: PlacedFrame[], arrows: PlacedArrow[]): Layout {
  const drawing = union([
    ...shapes.map(({ box }) => box),
    ...frames.map(({ box }) => box),
    ...arrows.flatMap(({ points, label }) => [label, ...points.map((point) => ({ ...point, w: 0, h: 0 }))]),
  ]);
  const width = Math.max(drawing.w, 560);
  const goal = textBlock(wrap(description.goal, 28, width), 28, "left");
  const source = description.source === undefined ? undefined : textBlock(wrap(`Source: ${description.source}`, 16, width), 16, "left", "quiet");
  const top = margin + goal.h + 44;
  const dx = Math.round(margin + (width - drawing.w) / 2 - drawing.x);
  const dy = Math.round(top - drawing.y);
  const shift = <T extends Point>(item: T): T => ({ ...item, x: item.x + dx, y: item.y + dy });
  const end = top + drawing.h;
  return {
    id: description.id,
    title: description.title,
    stages: description.stages.map(({ title, text, show }) => ({ title, text, show })),
    width: Math.ceil(width + 2 * margin),
    height: Math.ceil(end + margin + (source ? source.h + 22 : 0)),
    goal: { ...goal, x: margin, y: margin - 6 },
    ...(source && { source: { ...source, x: margin, y: end + 22 } }),
    shapes: shapes.map((shape) => moveShape(shape, dx, dy)),
    frames: frames.map((frame) => ({ ...frame, box: shift(frame.box), title: shift(frame.title) })),
    arrows: arrows.map((arrow) => ({ ...arrow, points: arrow.points.map(shift), label: shift(arrow.label) })),
  };
}

function textBlock(lines: string[], size: number, align: TextBlock["align"], colour: Colour = "ink"): TextBlock {
  return { x: 0, y: 0, w: Math.max(0, ...lines.map((line) => measure(line, size))), h: lines.length * size * lineHeight, lines, size, align, colour };
}

function moveShape(shape: PlacedShape, dx: number, dy: number): PlacedShape {
  const move = <T extends Point>(item: T): T => ({ ...item, x: item.x + dx, y: item.y + dy });
  return {
    ...shape,
    box: move(shape.box),
    title: move(shape.title),
    ...(shape.bullets && { bullets: move(shape.bullets) }),
    tiles: shape.tiles.map((tile) => ({ ...tile, box: move(tile.box), ...(tile.text && { text: move(tile.text) }) })),
  };
}

type Draft = PlacedShape & Pick<Box, "w" | "h">;

/** A shape at 0,0, just large enough for what is in it. */
function draftOf(shape: Shape, least: { w: number; h: number } = { w: 0, h: 0 }): Draft {
  const { id, stage, kind } = shape;
  if (kind === "note") {
    const title = textBlock(wrap(shape.text, shape.size, 200), shape.size, "left");
    const box = { x: 0, y: 0, w: Math.max(title.w, least.w), h: Math.max(title.h, least.h) };
    return { id, stage, kind, box, title, tiles: [], w: box.w, h: box.h };
  }
  const isRound = kind === "agent" || kind === "decision";
  // One bullet is a caption, not a list.
  const isList = !isRound && shape.bullets.length > 1;
  const title = textBlock(wrap(shape.title, 20, isRound ? 140 : 200), 20, "center");
  const bulletLines = shape.bullets.flatMap((bullet) => {
    if (!isList) return wrap(bullet, 16, bulletWidth);
    return wrap(bullet, 16, bulletWidth).map((line, i) => (i ? `  ${line}` : `- ${line}`));
  });
  const bullets = textBlock(bulletLines, 16, isList ? "left" : "center");
  const tiles = tileRow(shape);
  const tileBox = tiles.length ? union(tiles.map(({ box }) => box)) : { x: 0, y: 0, w: 0, h: 0 };
  const inner = {
    w: Math.max(title.w, bullets.w, tileBox.w),
    h: title.h + (tiles.length ? tileBox.h + 12 : 0) + (bulletLines.length ? bullets.h + 8 : 0),
  };

  const size = { w: 0, h: 0 };
  let top = 0;
  if (kind === "agent") {
    size.w = Math.max(inner.w * 1.3 + 16, 150, least.w);
    size.h = Math.max(inner.h / Math.sqrt(1 - (inner.w / size.w) ** 2) + 10, 88);
  } else if (kind === "decision") {
    size.w = Math.max(inner.w * 1.75 + 20, 150, least.w);
    size.h = Math.max(inner.h / (1 - inner.w / size.w) + 10, 100);
  } else {
    const cap = kind === "store" ? capHeight : 0;
    size.w = Math.max(inner.w + 36, 120, least.w);
    size.h = inner.h + 30 + 3 * cap;
    top = cap / 2;
  }
  size.h = Math.max(size.h, least.h);
  const [w, h] = [Math.ceil(size.w), Math.ceil(size.h)];
  let y = (h - inner.h) / 2 + top;
  const place = <T extends Box>(item: T): T => ({ ...item, x: (w - item.w) / 2, y });
  const placedTitle = place(title);
  y += title.h + (tiles.length ? 12 : 8);
  const tilesAt = place(tileBox);
  if (tiles.length) y += tileBox.h + 8;
  return {
    id,
    stage,
    kind,
    box: { x: 0, y: 0, w, h },
    title: placedTitle,
    ...(bulletLines.length && { bullets: place(bullets) }),
    tiles: tiles.map((tile) => ({
      ...tile,
      box: { ...tile.box, x: tile.box.x + tilesAt.x, y: tilesAt.y },
      ...(tile.text && { text: { ...tile.text, x: tile.text.x + tilesAt.x, y: tile.text.y + tilesAt.y } }),
    })),
    w,
    h,
  };
}

function tileRow(shape: Exclude<Shape, { kind: "note" }>): Tile[] {
  let x = 0;
  const next = (w: number, h: number, i: number, text?: TextBlock): Tile => {
    const box = { x, y: 0, w, h };
    x += w + (text ? 8 : 16);
    const inside = text && { ...text, x: box.x + (w - text.w) / 2, y: (h - text.h) / 2 };
    return { box, isFollowed: shape.follow === i + 1, ...(inside && { text: inside }) };
  };
  if (shape.tiles) {
    return shape.tiles.map((tile, i) => {
      const text = textBlock([tile], 16, "center");
      return next(Math.ceil(text.w) + 18, 34, i, text);
    });
  }
  return Array.from({ length: shape.dots ?? 0 }, (_, i) => next(26, 72, i));
}

type Labelled = { arrow: Arrow; label: TextBlock }[];

/** Two arrows between the same neighbours run side by side, so both shapes must be wide enough for both labels. */
function makeRoomForSideBySideArrows(drafts: { shape: Shape; draft: Draft }[], labelled: Labelled) {
  for (const a of drafts) {
    for (const b of drafts) {
      const between = labelled.filter(({ arrow }) => arrow.from === a.shape.id && arrow.to === b.shape.id);
      const back = labelled.filter(({ arrow }) => arrow.from === b.shape.id && arrow.to === a.shape.id);
      const all = [...between, ...back].map(({ label }) => label);
      if (!between.length || all.length < 2) continue;
      const least = isInLine(a.shape, b.shape, "y")
        ? { w: 2 * Math.max(...all.map(({ w }) => w)) + 60, h: 0 }
        : { w: 0, h: all.reduce((sum, { h }) => sum + h + 26, 0) + 20 };
      for (const end of [a, b]) {
        end.draft = draftOf(end.shape, { w: Math.max(least.w, end.draft.w), h: Math.max(least.h, end.draft.h) });
      }
    }
  }
}

/** Whether a line along the axis can join the two shapes. */
function isInLine(a: Shape, b: Shape, axis: "x" | "y"): boolean {
  const [p, q] = [a.cells, b.cells];
  return axis === "x" ? p.top <= q.bottom && q.top <= p.bottom : p.left <= q.right && q.left <= p.right;
}

function tracks(count: number, items: { from: number; to: number; size: number }[]): number[] {
  const sizes = Array.from({ length: count }, (_, i) =>
    Math.max(0, ...items.filter(({ from, to }) => from === i && to === i).map(({ size }) => size)),
  );
  for (const { from, to, size } of items.filter((item) => item.to > item.from)) {
    const missing = size - sizes.slice(from, to + 1).reduce((sum, track) => sum + track, 0) - 60 * (to - from);
    if (missing > 0) for (let i = from; i <= to; i++) sizes[i] = (sizes[i] ?? 0) + missing / (to - from + 1);
  }
  return sizes;
}

function positions(sizes: number[], gap: (i: number) => number): number[] {
  let at = 0;
  return sizes.map((size, i) => {
    const start = at;
    at += size + gap(i);
    return start;
  });
}

/** Where a path may run: through the gaps, and around the outside. */
function lanes(starts: number[], sizes: number[], first: number, last: number): number[] {
  const inside = starts.slice(1).flatMap((start, i) => {
    const from = (starts[i] ?? 0) + (sizes[i] ?? 0);
    return [0.5, 0.25, 0.75].map((part) => Math.round(from + (start - from) * part));
  });
  return [...inside, first - 34, first - 62, last + 34, last + 62];
}

type Pad = Record<"left" | "right" | "top" | "bottom", number>;

/** Space around a frame's shapes; a frame that holds another one keeps clear of it. */
function padding(frame: Frame, frames: Frame[], members: (frame: Frame) => Shape["cells"][]): Pad {
  const pad: Pad = { left: framePad, right: framePad, top: frameTop, bottom: framePad };
  const edges = (cells: Shape["cells"][]) => ({
    left: Math.min(...cells.map((cell) => cell.left)),
    right: Math.max(...cells.map((cell) => cell.right)),
    top: Math.min(...cells.map((cell) => cell.top)),
    bottom: Math.max(...cells.map((cell) => cell.bottom)),
  });
  const own = edges(members(frame));
  for (const other of frames) {
    const isInside = other !== frame && other.around.length < frame.around.length && other.around.every((id) => frame.around.includes(id));
    if (!isInside) continue;
    const inner = padding(other, frames, members);
    const edge = edges(members(other));
    for (const side of ["left", "right", "top", "bottom"] as const) {
      if (edge[side] === own[side]) pad[side] = Math.max(pad[side], inner[side] + (side === "top" ? frameTop - 8 : 20));
    }
  }
  return pad;
}


import type { Box, Point } from "./geometry";
import { capHeight, frameColour, type Layout, type PlacedArrow, type PlacedFrame, type PlacedShape, type TextBlock } from "./arrange";
import type { Colour } from "./palette";

interface Common {
  id: string;
  /** Elements with the same group belong together; Excalidraw selects and moves them as one. */
  group?: string;
  stroke?: Colour;
  fill?: Colour;
  strokeWidth: 1 | 2;
}

/** The few things a board is drawn with. Both file formats are written from this one list. */
export type Mark =
  | (Common & { type: "rectangle"; box: Box; isRound: boolean })
  | (Common & { type: "ellipse" | "diamond"; box: Box })
  | (Common & { type: "line"; points: Point[] })
  | (Common & { type: "arrow"; points: Point[]; from: string; to: string })
  /** `inside` names the shape or arrow that holds the text. */
  | { type: "text"; id: string; group?: string; text: TextBlock; inside?: string };

// Every mark's id says what it is, so nothing an author names can take the id of something else.
// Author ids never hold a colon.
const shapeId = (id: string) => `shape:${id}`;
const frameId = (id: string) => `frame:${id}`;

/** The marks of a board by stage. Stage 0 is what always shows: the goal line and the source. */
export function drawBoard(layout: Layout): Mark[][] {
  const { goal, source } = layout;
  const always: Mark[] = [
    { type: "text", id: "goal", text: goal },
    // The hand-drawn line under the last line of the goal.
    {
      type: "line",
      id: "goal-line",
      stroke: "ink",
      strokeWidth: 2,
      points: [
        { x: goal.x, y: goal.y + goal.h + 5 },
        { x: goal.x + Math.min(goal.w, 220), y: goal.y + goal.h + 3 },
      ],
    },
    ...(source ? [{ type: "text", id: "source", text: source } as const] : []),
  ];
  const stages = layout.stages.map((_, i) => [
    ...layout.frames.filter(({ stage }) => stage === i + 1).flatMap(drawFrame),
    ...layout.shapes.filter(({ stage }) => stage === i + 1).flatMap(drawShape),
    ...layout.arrows.filter(({ stage }) => stage === i + 1).flatMap(drawArrow),
  ]);
  return [always, ...stages];
}

function drawFrame({ id: name, kind, box, title }: PlacedFrame): Mark[] {
  const id = frameId(name);
  return [
    { type: "rectangle", id, group: id, box, isRound: true, stroke: frameColour[kind], strokeWidth: 2 },
    { type: "text", id: `${id}:title`, group: id, text: title },
  ];
}

const fills: Partial<Record<PlacedShape["kind"], Colour>> = {
  input: "resultSoft",
  result: "resultSoft",
  agent: "agentSoft",
  model: "agentSoft",
  store: "storeSoft",
};

function drawShape({ id: shapeName, kind, box, title, bullets, tiles }: PlacedShape): Mark[] {
  const id = shapeId(shapeName);
  if (kind === "note") return [{ type: "text", id, text: title }];
  const group = bullets || tiles.length || kind === "store" ? { group: id } : {};
  const fill = fills[kind] && { fill: fills[kind] };
  const look = { ...group, stroke: "ink", strokeWidth: 2, ...fill } as const;
  return [
    ...(kind === "store"
      ? drawStore(id, box)
      : kind === "agent"
        ? [{ type: "ellipse", id, box, ...look } as const]
        : kind === "decision"
          ? [{ type: "diamond", id, box, ...look } as const]
          : [{ type: "rectangle", id, box, isRound: true, ...look } as const]),
    { type: "text", id: `${id}:title`, ...group, text: title, inside: id },
    ...tiles.flatMap((tile, i): Mark[] => {
      const name = `${id}:tile-${i + 1}`;
      const outline = { stroke: "ink", strokeWidth: tile.isFollowed ? 2 : 1, group: id } as const;
      return [
        { type: "rectangle", id: name, box: tile.box, isRound: true, fill: "paper", ...outline },
        ...(tile.text ? [{ type: "text", id: `${name}:text`, group: id, text: tile.text, inside: name } as const] : dots(name, id, tile.box)),
      ];
    }),
    ...(bullets ? [{ type: "text", id: `${id}:bullets`, group: id, text: bullets } as const] : []),
  ];
}

function dots(name: string, group: string, box: Box): Mark[] {
  const size = 7;
  return [0, 1, 2, 3].map((i) => ({
    type: "ellipse",
    id: `${name}:dot-${i + 1}`,
    group,
    box: { x: box.x + (box.w - size) / 2, y: box.y + 10 + i * ((box.h - 20 - size) / 3), w: size, h: size },
    stroke: "ink",
    fill: "ink",
    strokeWidth: 1,
  }));
}

/** A cylinder from shapes Excalidraw knows. Its body holds the text and the arrows. */
function drawStore(id: string, { x, y, w, h }: Box): Mark[] {
  const outline = { group: id, stroke: "ink", strokeWidth: 2 } as const;
  const cap = { x, w, h: 2 * capHeight };
  const [top, low] = [y + capHeight, y + h - capHeight];
  return [
    { type: "ellipse", id: `${id}:foot`, box: { ...cap, y: y + h - cap.h }, fill: "storeSoft", ...outline },
    { type: "rectangle", id, group: id, box: { x, y: top, w, h: low - top }, isRound: false, fill: "storeSoft", strokeWidth: 2 },
    { type: "line", id: `${id}:left`, points: [{ x, y: top }, { x, y: low }], ...outline },
    { type: "line", id: `${id}:right`, points: [{ x: x + w, y: top }, { x: x + w, y: low }], ...outline },
    { type: "ellipse", id: `${id}:cap`, box: { ...cap, y }, fill: "storeSoft", ...outline },
  ];
}

function drawArrow({ name, from, to, points, label }: PlacedArrow): Mark[] {
  const id = `arrow:${name.replace(" -> ", ":")}`;
  return [
    { type: "arrow", id, points, from: shapeId(from), to: shapeId(to), stroke: "ink", strokeWidth: 2 },
    { type: "text", id: `${id}:label`, text: label, inside: id },
  ];
}

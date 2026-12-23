import { drawBoard, type Mark } from "./draw";
import { centre, union, type Box } from "./geometry";
import type { Layout } from "./arrange";
import { lineHeight } from "./measure";
import { palette, type Colour } from "./palette";
import { seedFor, seedOf } from "./rough";

const excalifont = 5;

/** Writes a board as an Excalidraw file: text bound to its shape, arrows bound at both ends. */
export function toExcalidraw(layout: Layout): string {
  const marks = drawBoard(layout).flat();
  const elements = marks.map((mark) => element(mark, marks));
  const scene = {
    type: "excalidraw",
    version: 2,
    source: "learning-os",
    elements,
    appState: { gridSize: null, viewBackgroundColor: palette.paper.light },
    files: {},
  };
  return `${JSON.stringify(scene, null, 1)}\n`;
}

function element(mark: Mark, all: Mark[]) {
  const box = boxOf(mark);
  const common = {
    id: mark.id,
    x: round(box.x),
    y: round(box.y),
    width: round(box.w),
    height: round(box.h),
    angle: 0,
    strokeColor: hex(mark.type === "text" ? mark.text.colour : mark.stroke),
    backgroundColor: hex(mark.type === "text" ? undefined : mark.fill),
    fillStyle: "solid",
    strokeWidth: mark.type === "text" ? 1 : mark.strokeWidth,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: mark.group ? [mark.group] : [],
    frameId: null,
    index: null,
    roundness: null as { type: number } | null,
    seed: seedFor(mark),
    version: 1,
    versionNonce: seedOf(`${mark.id}#`),
    isDeleted: false,
    boundElements: all.flatMap((other) => {
      if (other.type === "text" && other.inside === mark.id) return [{ type: "text", id: other.id }];
      if (other.type === "arrow" && (other.from === mark.id || other.to === mark.id)) return [{ type: "arrow", id: other.id }];
      return [];
    }),
    updated: 1,
    link: null,
    locked: false,
  };
  switch (mark.type) {
    case "rectangle":
      return { ...common, type: mark.type, roundness: mark.isRound ? { type: 3 } : null };
    case "diamond":
      return { ...common, type: mark.type, roundness: { type: 2 } };
    case "ellipse":
      return { ...common, type: mark.type };
    case "text": {
      const { lines, size, align } = mark.text;
      const content = lines.join("\n");
      const holder = all.find((other) => other.id === mark.inside);
      // A title above bullets or tiles belongs at the top of its shape; alone, in the middle.
      const isTop = holder && holder.type !== "arrow" && Math.abs(centre(boxOf(holder)).y - centre(box).y) > 4;
      return {
        ...common,
        type: mark.type,
        text: content,
        originalText: content,
        fontSize: size,
        fontFamily: excalifont,
        textAlign: align,
        verticalAlign: holder && !isTop ? "middle" : "top",
        containerId: mark.inside ?? null,
        autoResize: true,
        lineHeight,
      };
    }
    case "line":
      return { ...common, type: mark.type, ...path(mark), startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null };
    case "arrow": {
      const [start, end] = [mark.points[0], mark.points.at(-1)];
      const bind = (id: string, point = start) => {
        const shape = all.find((other) => other.id === id);
        if (!shape || !point) return null;
        const { x, y, w, h } = boxOf(shape);
        return { elementId: id, focus: 0, gap: 5, fixedPoint: [offCentre((point.x - x) / w), offCentre((point.y - y) / h)] };
      };
      return {
        ...common,
        type: mark.type,
        ...path(mark),
        elbowed: true,
        startBinding: bind(mark.from),
        endBinding: bind(mark.to, end),
        startArrowhead: null,
        endArrowhead: "triangle",
        fixedSegments: null,
        startIsSpecial: null,
        endIsSpecial: null,
      };
    }
  }
}

function path({ points }: Extract<Mark, { type: "line" | "arrow" }>) {
  const [start = { x: 0, y: 0 }] = points;
  return {
    x: round(start.x),
    y: round(start.y),
    points: points.map(({ x, y }) => [round(x - start.x), round(y - start.y)]),
    lastCommittedPoint: null,
  };
}

function boxOf(mark: Mark): Box {
  if (mark.type === "text") return mark.text;
  if (mark.type === "line" || mark.type === "arrow") return union(mark.points.map((point) => ({ ...point, w: 0, h: 0 })));
  return mark.box;
}

const hex = (colour?: Colour) => (colour ? palette[colour].light : "transparent");
const round = (value: number) => Number(value.toFixed(2));
/** Excalidraw avoids exactly one half, where an elbow arrow could turn either way. */
const offCentre = (ratio: number) => (Math.abs(ratio - 0.5) < 0.0001 ? 0.5001 : Number(ratio.toFixed(4)));


import type { Box } from "./geometry";
import { palette, type Colour } from "./palette";

/** One thing to draw. Only these two kinds exist, so nothing else in a file can reach the page. */
export type Piece =
  | { d: string; stroke?: Colour; fill?: Colour; width?: number }
  | { text: string; x: number; y: number; size: number; fill: Colour };

export interface Stage {
  title: string;
  text: string;
  /** What the stage adds to the drawing, in words. */
  detail: string;
  /** Where a small screen looks first, when not everything new fits. */
  focus: Box;
  /** The box around everything new. */
  whole: Box;
  /** Each new thing a learner has to be able to see, in the order it is named. */
  parts: Box[];
  pieces: Piece[];
}

/** A board as plain data, ready for the viewer. */
export interface Board {
  id: string;
  title: string;
  goal: string;
  width: number;
  height: number;
  /** Always visible: the goal line and the source. */
  always: Piece[];
  stages: Stage[];
}

export type BoardResult = { ok: true; board: Board } | { ok: false; reason: string };

class Unreadable extends Error {}

const colours = new Map<string, Colour>(
  (Object.keys(palette) as Colour[]).flatMap((name) => [[palette[name].light, name] as const, [palette[name].dark, name] as const]),
);
/** In bytes. A full board is about 100 KB. */
const largestFile = 500_000;
const token = /<(\/?)([a-z]+)((?:\s[\w:-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };

/**
 * Reads a board SVG written by the generator, light or dark. The vault is not trusted: the file is
 * never put into the page. It is taken apart into numbers, path data, known colours and text, and
 * the viewer draws those with React. Anything the generator would not write makes the whole file
 * unreadable. The viewer uses the app's own colours, so one of the two files is enough for both themes.
 */
export function readBoard(svg: string): BoardResult {
  try {
    if (svg.length > largestFile || new TextEncoder().encode(svg).length > largestFile) {
      throw new Unreadable("The file is larger than 500 KB.");
    }
    return { ok: true, board: parse(svg) };
  } catch (error) {
    return { ok: false, reason: error instanceof Unreadable ? error.message : "The file cannot be read as a board." };
  }
}

function parse(svg: string): Board {
  let root: Map<string, string> | undefined;
  let title = "";
  const groups: { attributes: Map<string, string>; pieces: Piece[] }[] = [];
  const open: { tag: string; attributes: Map<string, string>; text: string }[] = [];

  let at = 0;
  while (at < svg.length) {
    token.lastIndex = at;
    const match = token.exec(svg);
    if (!match) throw new Unreadable(`This is not a board SVG at character ${at}.`);
    at = token.lastIndex;
    const [, closing, tag = "", rest = "", selfClosing, text] = match;
    const parent = open.at(-1);
    if (text !== undefined) {
      if (parent && ["title", "desc", "text"].includes(parent.tag)) parent.text += decode(text);
      else if (text.trim()) throw new Unreadable("There is loose text in the file.");
      continue;
    }
    if (!closing) {
      const holder = { svg: undefined, title: "svg", desc: "svg", rect: "svg", g: "svg", path: "g", text: "g" }[tag];
      if ((tag !== "svg" && !holder) || parent?.tag !== holder) throw new Unreadable(`<${tag}> is not allowed there.`);
      const attributes = new Map([...rest.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name = "", value = ""]) => [name, decode(value)]));
      if (tag === "svg") {
        if (root) throw new Unreadable("There are two drawings in the file.");
        root = attributes;
      }
      if (tag === "g") groups.push({ attributes, pieces: [] });
      open.push({ tag, attributes, text: "" });
    }
    if (closing || selfClosing) {
      const done = open.pop();
      if (done?.tag !== tag) throw new Unreadable(`</${tag}> closes nothing.`);
      if (tag === "title") title = done.text;
      if (tag === "path") groups.at(-1)?.pieces.push(readPath(done.attributes));
      if (tag === "text") groups.at(-1)?.pieces.push(readText(done.attributes, done.text));
    }
  }

  const [always, ...stages] = groups;
  if (!root || !always || !stages.length || open.length) throw new Unreadable("The file is cut off or empty.");
  groups.forEach(({ attributes }, i) => {
    if (attributes.get("data-stage") !== String(i)) throw new Unreadable("The stages are not in order.");
  });
  const [, , width = 0, height = 0] = numbers(need(root, "viewBox"), 4);
  if (width <= 0 || height <= 0) throw new Unreadable("The drawing has no size.");
  return {
    id: need(root, "data-board"),
    goal: need(root, "data-goal"),
    title,
    width,
    height,
    always: always.pieces,
    stages: stages.map(({ attributes, pieces }) => {
      const [name, text, detail] = ["data-title", "data-text", "data-detail"].map((key) => need(attributes, key));
      return {
        title: name ?? "",
        text: text ?? "",
        detail: detail ?? "",
        focus: box(need(attributes, "data-focus")),
        whole: box(need(attributes, "data-whole")),
        parts: need(attributes, "data-parts").split(",").map(box),
        pieces,
      };
    }),
  };
}

function box(value: string): Box {
  const [x = 0, y = 0, w = 0, h = 0] = numbers(value, 4);
  if (w <= 0 || h <= 0) throw new Unreadable(`"${value}" is a box without a size.`);
  return { x, y, w, h };
}

function readPath(attributes: Map<string, string>): Piece {
  const d = need(attributes, "d");
  if (!/^[MLCQ\d\s.,-]+$/.test(d)) throw new Unreadable("A path has data that is not a drawing.");
  const [stroke, fill] = [colour(attributes.get("stroke")), colour(attributes.get("fill"))];
  const width = attributes.get("stroke-width");
  return { d, ...(stroke && { stroke }), ...(fill && { fill }), ...(width !== undefined && { width: numbers(width, 1)[0] ?? 1 }) };
}

function readText(attributes: Map<string, string>, text: string): Piece {
  const [x = 0, y = 0, size = 0] = numbers(["x", "y", "font-size"].map((key) => need(attributes, key)).join(" "), 3);
  return { text, x, y, size, fill: colour(attributes.get("fill")) ?? "ink" };
}

function need(attributes: Map<string, string>, name: string): string {
  const value = attributes.get(name);
  if (value === undefined) {
    throw new Unreadable(
      name.startsWith("data-") ? "Another version of the generator made this board. Run `npm run boards` again." : `The attribute ${name} is missing.`,
    );
  }
  return value;
}

function numbers(value: string, count: number): number[] {
  const parts = value.split(" ").map((part) => (/^-?\d{1,9}(\.\d+)?$/.test(part) ? Number(part) : NaN));
  if (parts.length !== count || parts.some(Number.isNaN)) throw new Unreadable(`"${value}" should be ${count} numbers.`);
  return parts;
}

function colour(value: string | undefined): Colour | undefined {
  if (value === undefined || value === "none") return undefined;
  const name = colours.get(value);
  if (!name) throw new Unreadable(`"${value}" is not a board colour.`);
  return name;
}

const decode = (text: string) => text.replace(/&(amp|lt|gt|quot);/g, (entity) => entities[entity] ?? entity);

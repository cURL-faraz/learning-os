// The HTML of a lesson's text, read as the plain text a learner sees. Pure, for the server and the
// browser: both count the same characters. The content module makes this HTML; every `<`, `>`, `&` and
// `"` in it that is not markup is escaped, so tags can be told from text without a parser.

export { withoutHidden } from "./hidden";
export { storable } from "./storable";

/** One paragraph, list, table, quotation or piece of code. */
export interface Block {
  html: string;
  text: string;
  /** Where its text is in the text of its step. */
  from: number;
  to: number;
}

/** A step of a lesson, as the content module gives it or as the page got it. */
export interface TextStep {
  core: readonly ({ kind: "text"; html: string } | { kind: "board" | "scene" | "exercise" | "question" })[];
  underTheHood: { html: string } | null;
}

export interface StepText {
  text: string;
  /** For each part of the core its blocks, or null when it is not text. */
  core: (Block[] | null)[];
  underTheHood: Block[];
}

/** A piece of a step's text, in the words of the step at that time (ADR 10). */
export interface Quote {
  stepTitle: string;
  quote: string;
  before: string;
  after: string;
}

/** A highlight to draw. The look is a name for the stylesheet, the label is what a screen reader says. */
export interface Highlighted {
  id: string;
  from: number;
  to: number;
  look: string;
  label: string;
}

const tagOrText = /<(\/?)([a-z][a-z\d]*)[^>]*>|[^<]+/g;
const alone = new Set(["br", "hr"]);
const blockTag = /^<\/?(?:p|h\d|ul|ol|li|pre|blockquote|div|table|thead|tbody|tr|th|td|hr)\b/;
const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };
const entityOrCharacter = /&(?:amp|lt|gt|quot);|[^]/g;
const around = 64;

const plain = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot);/g, (entity) => entities[entity] ?? entity);

function splitBlocks(html: string): string[] {
  const blocks: string[] = [];
  let [depth, start] = [0, 0];
  for (const { 0: found, 1: slash, 2: tag, index } of html.matchAll(tagOrText)) {
    if (!tag) continue;
    if (!slash && depth === 0) start = index;
    if (!alone.has(tag)) depth += slash ? -1 : 1;
    if (depth === 0) blocks.push(html.slice(start, index + found.length));
  }
  return blocks;
}

/** The text of a step: all its blocks in the order they are shown, with a line end between them. */
export function readText({ core, underTheHood }: TextStep): StepText {
  let text = "";
  const read = (html: string) =>
    splitBlocks(html).map((block): Block => {
      if (text) text += "\n";
      const from = text.length;
      const own = plain(block);
      text += own;
      return { html: block, text: own, from, to: text.length };
    });
  const parts = core.map((part) => (part.kind === "text" ? read(part.html) : null));
  const hood = read(underTheHood?.html ?? "");
  return { text, core: parts, underTheHood: hood };
}

export function quoteAt(stepTitle: string, text: string, from: number, to: number): Quote {
  return { stepTitle, quote: text.slice(from, to), before: text.slice(Math.max(from - around, 0), from), after: text.slice(to, to + around) };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Where the last words of a stretch of text start: about `length` characters, never inside a word, or inside a sign when there is no white space. */
export function lastWords(text: string, { from, to }: { from: number; to: number }, length: number): number {
  if (to - from <= length) return from;
  const starts = Array.from(graphemes.segment(text.slice(from, to)), ({ index }) => from + index);
  const near = starts.filter((start) => start >= to - length);
  return near.find((start) => /\s/.test(text[start - 1] ?? "") && /\S/.test(text[start] ?? "")) ?? near[0] ?? starts.at(-1) ?? from;
}

/**
 * The block's HTML with its highlights in `mark` elements. Where some overlap, the shortest shows. The
 * first piece of each is a stop for the keyboard and names it, and its last piece ends it.
 */
export function markHtml({ html, from: start, to: end }: Block, highlights: readonly Highlighted[]): string {
  const here = highlights.filter(({ from, to }) => from < end && to > start).sort((a, b) => a.to - a.from - (b.to - b.from));
  if (!here.length) return html;
  const edges = new Set(here.flatMap(({ from, to }) => [from, to]));

  interface Piece {
    html: string;
    on: Highlighted[];
  }
  const pieces: Piece[] = [];
  let at = start;
  const tokens = [...html.matchAll(tagOrText)];
  tokens.forEach(({ 0: found, 2: tag }, index) => {
    if (tag) {
      pieces.push({ html: found, on: [] });
      return;
    }
    // A `mark` between two blocks would be a box of its own there, and move them.
    const isBetweenBlocks = !/\S/.test(found) && [tokens[index - 1], tokens[index + 1]].some((other) => blockTag.test(other?.[0] ?? ""));
    let piece: Piece | undefined;
    for (const [character] of found.matchAll(entityOrCharacter)) {
      const position = at++;
      if (!piece || edges.has(position)) {
        piece = { html: "", on: isBetweenBlocks ? [] : here.filter(({ from, to }) => from <= position && position < to) };
        pieces.push(piece);
      }
      piece.html += character;
    }
  });

  const first = new Map(here.map((highlight) => [highlight, pieces.find(({ on }) => on.includes(highlight))]));
  const last = new Map(here.map((highlight) => [highlight, pieces.findLast(({ on }) => on.includes(highlight))]));
  return pieces
    .map((piece) => {
      const [top] = piece.on;
      if (!top) return piece.html;
      const starting = piece.on.filter((highlight) => highlight.from >= start && first.get(highlight) === piece);
      const isEnd = piece.on.some((highlight) => highlight.to <= end && last.get(highlight) === piece);
      const attributes = [
        `data-marks="${piece.on.map(({ id }) => id).join(" ")}" data-look="${top.look}"`,
        starting.length ? ` tabindex="0" data-start="${starting.map(({ label }) => label).join(", ")}"` : "",
        isEnd ? " data-end" : "",
      ];
      return `<mark ${attributes.join("")}>${piece.html}</mark>`;
    })
    .join("");
}

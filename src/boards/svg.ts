import { drawBoard, type Mark } from "./draw";
import { union, type Box } from "./geometry";
import type { Layout, TextBlock } from "./arrange";
import { baseline, lineHeight, measure, visibleSpace, visibleSpaceWidth } from "./measure";
import { phone } from "./phone";
import { palette, type Colour, type Theme } from "./palette";
import { sketch } from "./rough";

/**
 * Writes a board as a plain SVG: paths and text, one group per stage, no styles, scripts or links.
 * The font is named, not embedded: inside the app the page provides it.
 */
export function toSvg(layout: Layout, theme: Theme): string {
  const hex = (colour: Colour) => palette[colour][theme];
  const { id, width, height, title, stages } = layout;
  const [always = [], ...drawn] = drawBoard(layout);
  const goal = layout.goal.lines.join(" ");
  const details = stages.map((_, i) => describeStage(layout, i + 1));
  const description = [goal, ...stages.map((stage, i) => `${i + 1}. ${stage.title}. ${stage.text} ${details[i] ?? ""}`)].join(" ");
  const draw = (marks: Mark[]) => marks.map((mark) => write(mark, marks, hex)).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${id}-title ${id}-desc" font-family="Excalifont, cursive" data-board="${id}" data-goal="${escape(goal)}">`,
    `<title id="${id}-title">${escape(title)}</title>`,
    `<desc id="${id}-desc">${escape(description)}</desc>`,
    `<rect width="${width}" height="${height}" fill="${hex("paper")}"/>`,
    `<g data-stage="0">${draw(always)}</g>`,
    ...drawn.map((marks, i) => {
      const { title: name, text } = stages[i] ?? { title: "", text: "" };
      const { focus, parts } = newIn(layout, i + 1);
      return `<g data-stage="${i + 1}" data-title="${escape(name)}" data-text="${escape(text)}" data-detail="${escape(details[i] ?? "")}" data-focus="${numbersOf(focus)}" data-whole="${numbersOf(union(parts))}" data-parts="${parts.map(numbersOf).join(",")}">${draw(marks)}</g>`;
    }),
    "</svg>\n",
  ].join("\n");
}

function write(mark: Mark, all: Mark[], hex: (colour: Colour) => string): string {
  if (mark.type === "text") return writeText(mark.text, hex);
  const label = all.find((other) => other.type === "text" && other.inside === mark.id);
  const paths = sketch(mark, mark.type === "arrow" && label?.type === "text" ? label.text : undefined);
  return paths
    .map(({ d, paint }) => {
      // An arrow has no fill of its own: its head takes the colour of its line.
      const colour = paint === "fill" ? (mark.fill ?? mark.stroke) : mark.stroke;
      if (!colour) return "";
      const look = paint === "fill" ? `fill="${hex(colour)}"` : `fill="none" stroke="${hex(colour)}" stroke-width="${mark.strokeWidth}" stroke-linecap="round"`;
      return `<path d="${d}" ${look}/>`;
    })
    .join("");
}

function writeText({ x, y, w, lines, size, align, colour }: TextBlock, hex: (colour: Colour) => string): string {
  return lines
    .map((line, i) => {
      let at = align === "center" ? x + (w - measure(line, size)) / 2 : x;
      const base = y + (i * lineHeight + baseline) * size;
      return line
        .split(visibleSpace)
        .map((run, part) => {
          const mark = part ? visibleSpaceMark(at, base, size, hex(colour)) : "";
          if (part) at += visibleSpaceWidth * size;
          const start = at;
          at += measure(run, size);
          // Browsers drop leading spaces, so place the text after them.
          const words = run.trimStart();
          const from = start + measure(run.slice(0, run.length - words.length), size);
          return words ? `${mark}<text x="${short(from)}" y="${short(base)}" font-size="${size}" fill="${hex(colour)}">${escape(words)}</text>` : mark;
        })
        .join("");
    })
    .join("");
}

function visibleSpaceMark(x: number, y: number, size: number, colour: string): string {
  const [left, end, high, low] = [x + size * 0.06, x + size * 0.42, y - size * 0.08, y + size * 0.14].map(short);
  return `<path d="M${left},${high} L${left},${low} L${end},${low} L${end},${high}" fill="none" stroke="${colour}" stroke-width="1.5" stroke-linecap="round"/>`;
}

const numbersOf = ({ x, y, w, h }: Box) => [x, y, w, h].map(Math.round).join(" ");

/**
 * What to look at in a stage: `parts` is every new shape, and the label of every new arrow the author
 * names, in the order they are listed. `focus` holds as many of them as a phone shows at the usual
 * size. When nothing of that is new it is the new arrows, and the title of a frame only when it is
 * all there is.
 */
export function newIn({ shapes, arrows, frames, stages }: Layout, stage: number): { focus: Box; parts: Box[] } {
  const isNew = (item: { stage: number }) => item.stage === stage;
  const parts = (stages[stage - 1]?.show ?? []).flatMap((id) => shapes.find((shape) => shape.id === id)?.box ?? arrows.find((arrow) => arrow.id === id)?.label ?? []);
  const [first, ...rest] = parts;
  if (first) {
    const [w, h] = [phone.w / phone.usual, phone.h / phone.usual];
    const focus = rest.reduce((seen, box) => {
      const both = union([seen, box]);
      return both.w <= w && both.h <= h ? both : seen;
    }, first);
    return { focus, parts };
  }
  const labels = arrows.filter(isNew).map(({ label }) => label);
  const others = labels.length ? labels : frames.filter(isNew).map(({ title }) => title);
  return { focus: union(others), parts: others };
}

/** What a stage adds, in words, for a learner who does not see the drawing. */
function describeStage({ shapes, arrows, frames }: Layout, stage: number): string {
  const isNew = (item: { stage: number }) => item.stage === stage;
  const say = (block?: TextBlock) => (block ? block.lines.join(" ").replace(/\s+/g, " ") : "");
  const name = (id: string) => say(shapes.find((shape) => shape.id === id)?.title);
  return [
    ...shapes.filter(isNew).map(({ title, tiles, bullets }) => {
      const inside = tiles.map(({ text }) => say(text).replaceAll(visibleSpace, "space+")).filter(Boolean);
      const points = (bullets?.lines ?? []).join(" ").replace(/^- /, "").split(" - ").map((line) => line.replace(/\s+/g, " "));
      return [say(title), [inside.join(", "), points.join("; ")].filter(Boolean).join(". ")].filter(Boolean).join(": ");
    }),
    ...arrows.filter(isNew).map(({ from, to, label }) => `Arrow from ${name(from)} to ${name(to)}: ${say(label)}`),
    ...frames.filter(isNew).map(({ title, around }) => `Frame "${say(title)}" around ${around.map(name).join(", ")}`),
  ]
    .map((sentence) => (/[.!?]$/.test(sentence) ? sentence : `${sentence}.`))
    .join(" ");
}

const short = (value: number) => Number(value.toFixed(1));

function escape(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

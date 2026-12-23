import { textSizes, type Problem } from "./description";
import { bottom, centre, contains, grow, overlaps, right, segments, span, union, type Box, type Point } from "./geometry";
import { frameColour, type Layout, type PlacedArrow, type PlacedShape, type TextBlock } from "./arrange";
import { crossesEdge } from "./arrows";
import { phone } from "./phone";
import { newIn } from "./svg";

/** In board units: about what a laptop shows with readable text. */
const widest = 1500;
const rearrange = "Move one of them in the grid, or leave an empty cell (a dot) for the arrow to pass.";

/** Looks at the finished drawing for anything that would make it hard to read. */
export function checkLayout(layout: Layout): Problem[] {
  const problems: Problem[] = [];
  const report = (element: string, message: string, fix: string) => problems.push({ element, message, fix });
  const { shapes, frames, arrows } = layout;

  shapes.forEach((shape, i) => {
    for (const other of shapes.slice(i + 1)) {
      if (overlaps(shape.box, other.box)) report(`shape "${shape.id}"`, `overlaps "${other.id}".`, "Give each its own cells in the grid.");
    }
    if (textsOf(shape).some((text) => !isInside(text, shape))) {
      report(`shape "${shape.id}"`, "has text that sticks out of it.", "Shorten the text.");
    }
    for (const tile of shape.tiles) {
      if (!contains(shape.box, tile.box) || (tile.text && !contains(tile.box, tile.text))) {
        report(`shape "${shape.id}"`, "has a tile that does not fit.", "Use fewer or shorter tiles.");
      }
    }
  });

  for (const frame of frames) {
    const element = `frame "${frame.id}"`;
    if (!contains(frame.box, frame.title)) report(element, "has a title wider than the frame.", "Shorten the title.");
    for (const shape of shapes) {
      const isMember = frame.around.includes(shape.id);
      if (isMember ? !contains(frame.box, shape.box) : overlaps(frame.box, shape.box)) {
        report(element, isMember ? `does not hold "${shape.id}".` : `also covers "${shape.id}".`, "Place the shapes of a frame side by side, with no other shape between them.");
      }
      if (overlaps(frame.title, shape.box)) report(element, `has its title on "${shape.id}".`, "Move the shape or shorten the title.");
    }
    for (const other of frames) {
      if (other.id > frame.id && crossesEdge(frame.box, other.box) && !contains(frame.box, other.box) && !contains(other.box, frame.box)) {
        report(element, `cuts through frame "${other.id}".`, "Put one frame fully inside the other, or keep them apart.");
      }
    }
  }

  arrows.forEach((arrow, i) => {
    const element = `arrow "${arrow.name}"`;
    if (!arrow.label.lines.join("").trim()) report(element, "has no label.", "Say in one to four words what moves or happens.");
    const lines = segments(arrow.points).map(([a, b]) => span(a, b));
    for (const shape of shapes) {
      if (overlaps(arrow.label, shape.box)) report(element, `has its label on "${shape.id}".`, `Shorten the label. ${rearrange}`);
      if (shape.id !== arrow.from && shape.id !== arrow.to && lines.some((line) => overlaps(line, shape.box))) {
        report(element, `crosses "${shape.id}".`, rearrange);
      }
    }
    for (const frame of frames) {
      if (overlaps(arrow.label, frame.title) || lines.some((line) => overlaps(line, frame.title))) {
        report(element, `covers the title of frame "${frame.id}".`, rearrange);
      }
    }
    arrows.forEach((other, j) => {
      if (j > i && overlaps(arrow.label, other.label)) report(element, `has its label on the label of "${other.name}".`, "Shorten the labels, or move a shape in the grid.");
      if (j !== i && lines.some((line) => overlaps(line, grow(other.label, -1)))) report(element, `runs through the label of "${other.name}".`, rearrange);
    });
    for (const [end, id] of [[arrow.points[0], arrow.from], [arrow.points.at(-1), arrow.to]] as const) {
      const box = shapes.find((shape) => shape.id === id)?.box;
      if (!box || !end || !overlaps({ ...end, w: 0.1, h: 0.1 }, grow(box, 8))) report(element, `does not touch "${id}".`, rearrange);
    }
  });

  for (const { element, text, allowed } of allTexts(layout)) {
    if (!(textSizes as readonly number[]).includes(text.size)) report(element, `has text of size ${text.size}.`, "Use 16, 20 or 28.");
    if (text.colour !== allowed) report(element, `has text in the colour "${text.colour}", which means nothing here.`, "Colour comes from the kind; only a frame's title is coloured.");
  }
  const page = { x: 0, y: 0, w: layout.width, h: layout.height };
  if (layout.width < layout.height) {
    report("board", `is taller than wide (${layout.width} by ${layout.height}).`, "Use more columns and fewer rows: a board is one landscape picture.");
  }
  if (layout.width > widest) report("board", ...tooWide(layout));
  if (allTexts(layout).some(({ text }) => !contains(page, text))) report("board", "has text outside the page.", "Shorten the text.");
  return problems;
}

/** Says what makes a board too wide. A second row only helps when the shapes themselves are not wide. */
function tooWide({ width, shapes, arrows }: Layout): [message: string, fix: string] {
  const wide = (text: string) => `is ${width} wide; the limit is ${widest}. ${text}`;
  // A shape or label wider than this is wider than wrapped text ever gets.
  const usual = 400;
  const shape = shapes.reduce((most, next) => (next.box.w > most.box.w ? next : most));
  const label = arrows.reduce<PlacedArrow | undefined>((most, next) => (most && most.label.w >= next.label.w ? most : next), undefined);
  if (label && label.label.w > Math.max(usual, shape.box.w)) {
    return [wide(`The label of arrow "${label.name}" takes ${Math.round(label.label.w)}.`), "Shorten the label, or break up its longest word."];
  }
  if (shape.box.w > usual && width - shape.box.w + usual <= widest) {
    const fix = shape.tiles.length ? "Use fewer or shorter tiles in it." : "Shorten its text, or break up its longest word.";
    return [wide(`Its widest shape is "${shape.id}" with ${shape.box.w}.`), fix];
  }
  const rows = shapes.map(({ box }) => shapes.filter((other) => other.box.y < centre(box).y && bottom(other.box) > centre(box).y));
  const extent = (row: PlacedShape[]) => union(row.map(({ box }) => box)).w;
  const row = rows.reduce((most, next) => (extent(next) > extent(most) ? next : most));
  const names = [...row].sort((a, b) => a.box.x - b.box.x).map(({ id }) => `"${id}"`);
  return [
    wide(`Its widest row has ${names.length} shapes: ${names.join(", ")}.`),
    names.length > 3 ? "Continue on a second row, or make two boards." : "Shorten the texts in that row, or make two boards.",
  ];
}

/** What makes a finished board harder to follow, without making it wrong. */
export function warnAbout(layout: Layout): Problem[] {
  const [mostWide, mostHigh] = [phone.w, phone.h].map((pixels) => pixels / phone.least - 2 * phone.margin) as [number, number];
  const stages = layout.stages.flatMap((stage, i) => {
    const { parts } = newIn(layout, i + 1);
    const { w, h } = union(parts);
    if (w <= mostWide && h <= mostHigh) return [];
    const names = stage.show.filter((id) => [...layout.shapes, ...layout.arrows].some((item) => item.id === id));
    const message = `does not fit a phone: ${(names.length ? names : stage.show).map((name) => `"${name}"`).join(", ")}.`;
    // With about 60 units between two shapes.
    const fitsAsColumn = parts.reduce((sum, part) => sum + part.h + 60, -60) <= mostHigh && parts.every((part) => part.w <= mostWide);
    const fix =
      parts.length < 2
        ? "Make it smaller: shorten its text or use fewer tiles."
        : `Show these in two stages${fitsAsColumn ? " or place them below each other" : ""}.`;
    return { element: `Stage ${i + 1}`, message, fix };
  });
  const paths = layout.arrows.map(({ name, points }) => ({ name, lines: segments(corners(points)).map(([a, b]) => span(a, b)) }));
  const crossings = paths.flatMap(({ name, lines }, i) =>
    paths.slice(i + 1).flatMap((other) =>
      // A line has no width, so only two that truly cross overlap; those that meet at an end do not.
      lines.some((line) => other.lines.some((theirs) => overlaps(line, theirs)))
        ? { element: `arrow "${name}"`, message: `crosses arrow "${other.name}".`, fix: "Move a shape in the grid, if another place keeps them apart." }
        : [],
    ),
  );
  return [...stages, ...crossings];
}

/** A path without the points that lie on a straight line, which the label needs. */
function corners(points: Point[]): Point[] {
  return points.filter((point, i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    return !before || !after || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
  });
}

const textsOf = (shape: PlacedShape): TextBlock[] => [shape.title, ...(shape.bullets ? [shape.bullets] : [])];

function allTexts({ goal, source, shapes, frames, arrows }: Layout) {
  return [
    { element: "goal", text: goal, allowed: "ink" },
    ...(source ? [{ element: "source", text: source, allowed: "quiet" }] : []),
    ...shapes.flatMap((shape) =>
      [...textsOf(shape), ...shape.tiles.flatMap(({ text }) => text ?? [])].map((text) => ({ element: `shape "${shape.id}"`, text, allowed: "ink" })),
    ),
    ...frames.map(({ id, kind, title }) => ({ element: `frame "${id}"`, text: title, allowed: frameColour[kind] })),
    ...arrows.map(({ name, label }) => ({ element: `arrow "${name}"`, text: label, allowed: "ink" })),
  ];
}

/** Whether every line of a text lies inside the real outline, which is narrower than its box for round shapes. */
function isInside(text: TextBlock, { kind, box }: PlacedShape): boolean {
  if (kind !== "agent" && kind !== "decision") return contains(box, text);
  const middle = centre(box);
  const corners = (part: Box) => [part.x, right(part)].flatMap((x) => [part.y, bottom(part)].map((y) => ({ x, y })));
  return corners(text).every(({ x, y }) => {
    const [dx, dy] = [Math.abs(x - middle.x) / (box.w / 2), Math.abs(y - middle.y) / (box.h / 2)];
    return kind === "agent" ? dx ** 2 + dy ** 2 <= 1 : dx + dy <= 1;
  });
}

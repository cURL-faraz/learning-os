import { textSizes, type Problem } from "./description";
import { bottom, centre, contains, grow, overlaps, right, segments, span, type Box } from "./geometry";
import { frameColour, type Layout, type PlacedShape, type TextBlock } from "./arrange";
import { crossesEdge } from "./arrows";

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
  if (layout.width > 1500) report("board", `is ${layout.width} wide, too wide to read.`, "Use fewer columns, or make two boards.");
  if (allTexts(layout).some(({ text }) => !contains(page, text))) report("board", "has text outside the page.", "Shorten the text.");
  return problems;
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

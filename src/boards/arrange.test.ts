import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { checkLayout, warnAbout } from "./check";
import { readDescription } from "./description";
import { overlaps, segments, span } from "./geometry";
import { layOut, type Layout } from "./arrange";

function layoutOf(yaml: string): Layout {
  const { description, problems } = readDescription(yaml);
  if (!description) throw new Error(JSON.stringify(problems));
  return layOut(description);
}

const board = (body: string) => `
id: b
title: B
goal: Goal
${body}`;
const example = () => layoutOf(readFileSync("fixtures/vault/Boards/agent-loop.board.yaml", "utf8"));
const shape = (layout: Layout, id: string) => {
  const found = layout.shapes.find((item) => item.id === id);
  if (!found) throw new Error(id);
  return found;
};
const arrow = (layout: Layout, name: string) => {
  const found = layout.arrows.find((item) => item.name === name);
  if (!found) throw new Error(name);
  return found;
};

const middle = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });

test("shapes of a row and of a column share their middle line", () => {
  const layout = example();
  const [agent, tools, memory] = ["agent", "tools", "memory"].map((id) => middle(shape(layout, id).box));
  expect(Math.abs((agent?.y ?? 0) - (tools?.y ?? 9))).toBeLessThanOrEqual(1);
  expect(Math.abs((agent?.x ?? 0) - (memory?.x ?? 9))).toBeLessThanOrEqual(1);
});

test("neighbours are joined by a straight line, two arrows run side by side", () => {
  const layout = example();
  expect(new Set(arrow(layout, "agent -> tools").points.map(({ y }) => Math.round(y))).size).toBe(1);
  const [save, recall] = [arrow(layout, "agent -> memory"), arrow(layout, "memory -> agent")];
  for (const { points } of [save, recall]) expect(new Set(points.map(({ x }) => Math.round(x))).size).toBe(1);
  expect(overlaps(save.label, recall.label)).toBe(false);
});

test("a return path goes around what stands between", () => {
  const layout = example();
  const lines = segments(arrow(layout, "check -> agent").points).map(([a, b]) => span(a, b));
  expect(lines.length).toBeGreaterThanOrEqual(3);
  expect(lines.some((line) => overlaps(line, shape(layout, "tools").box))).toBe(false);
});

test("the label is the middle of the middle part, where Excalidraw puts it", () => {
  for (const { points, label } of example().arrows) {
    expect(points.length % 2).toBe(0);
    const [a, b] = [points[points.length / 2 - 1], points[points.length / 2]];
    expect(label.x + label.w / 2).toBeCloseTo(((a?.x ?? 0) + (b?.x ?? 0)) / 2, 3);
    expect(label.y + label.h / 2).toBeCloseTo(((a?.y ?? 0) + (b?.y ?? 0)) / 2, 3);
  }
});

test("a shape may span rows, so one source can fan out", () => {
  const layout = layoutOf(board(`
grid: [a b, a c]
shapes: { a: { title: A }, b: { title: B }, c: { title: C } }
arrows: [{ from: a, to: b, label: one }, { from: a, to: c, label: two }]
stages: [{ title: t, text: t, show: [a, b, c] }]`));
  const [a, b, c] = ["a", "b", "c"].map((id) => middle(shape(layout, id).box).y);
  expect(Math.abs((a ?? 0) - ((b ?? 0) + (c ?? 0)) / 2)).toBeLessThanOrEqual(1);
  expect(checkLayout(layout)).toEqual([]);
});

const damage: [string, (layout: Layout) => void, string][] = [
  ["overlapping shapes", (l) => (shape(l, "tools").box.x = shape(l, "agent").box.x), 'shape "agent" overlaps "tools".'],
  ["text outside a box", (l) => (shape(l, "tools").title.x -= 200), 'shape "tools" has text that sticks out of it.'],
  ["text in the corner of an ellipse", (l) => Object.assign(shape(l, "agent").title, { x: shape(l, "agent").box.x, y: shape(l, "agent").box.y }), 'shape "agent" has text that sticks out of it.'],
  ["a label on a shape", (l) => Object.assign(arrow(l, "agent -> tools").label, middle(shape(l, "tools").box)), 'arrow "agent -> tools" has its label on "tools".'],
  ["a line through a stranger", (l) => { const { points } = arrow(l, "check -> agent"); const { y } = middle(shape(l, "tools").box); points.forEach((point) => (point.y = y)); }, 'arrow "check -> agent" crosses "tools".'],
  ["a missing label", (l) => (arrow(l, "agent -> tools").label.lines = [""]), 'arrow "agent -> tools" has no label.'],
  ["an odd text size", (l) => (shape(l, "tools").title.size = 18), 'shape "tools" has text of size 18.'],
  ["colour without meaning", (l) => (shape(l, "tools").title.colour = "loop"), 'shape "tools" has text in the colour "loop", which means nothing here.'],
  ["a portrait board", (l) => (l.height = l.width + 1), "board is taller than wide"],
  ["a loose arrow", (l) => { const [first] = arrow(l, "agent -> tools").points; if (first) first.x += 40; }, 'arrow "agent -> tools" does not touch "agent".'],
];

test.each(damage)("the checker finds %s", (_name, break_, message) => {
  const layout = structuredClone(example());
  expect(checkLayout(layout)).toEqual([]);
  break_(layout);
  const found = checkLayout(layout);
  expect(found.map((problem) => `${problem.element} ${problem.message}`).join("\n")).toContain(message);
  for (const { fix } of found) expect(fix).toMatch(/^[A-Z].+\.$/);
});

test("arrows that cross get a warning; arrows that only turn or meet do not", () => {
  const layout = structuredClone(example());
  expect(warnAbout(layout)).toEqual([]);
  const { x, y } = shape(layout, "tools").box;
  arrow(layout, "agent -> tools").points = [{ x: x - 100, y }, { x, y }, { x: x + 100, y }];
  arrow(layout, "tools -> check").points = [{ x, y: y - 50 }, { x, y: y + 50 }];
  expect(warnAbout(layout).map(({ element, message }) => `${element} ${message}`)).toContain('arrow "agent -> tools" crosses arrow "tools -> check".');
});

test("a full board is laid out quickly", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const arrows = ids.flatMap((from, i) => [1, 4].map((step) => `{ from: ${from}, to: ${ids[(i + step) % 9] ?? ""}, label: goes there }`));
  const start = performance.now();
  layoutOf(board(`
grid: [a b c, d e f, g h i]
shapes: { ${ids.map((id) => `${id}: { title: ${id} }`).join(", ")} }
arrows: [${arrows.slice(0, 16).join(", ")}]
stages: [{ title: t, text: t, show: [${ids.join(", ")}] }]`));
  // About 1.3 s on a laptop and 2.4 s on GitHub's machines.
  expect(performance.now() - start).toBeLessThan(5000);
});

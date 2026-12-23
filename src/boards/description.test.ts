import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { generateBoard } from "./generate";

interface Raw {
  grid: string[];
  shapes: Record<string, Record<string, unknown>>;
  frames: Record<string, unknown>[];
  arrows: Record<string, unknown>[];
  stages: { title: string; text: string; show: string[] }[];
  [key: string]: unknown;
}

const good = readFileSync("fixtures/vault/Boards/agent-loop.board.yaml", "utf8");

function problemsAfter(change: (board: Raw) => unknown): string[] {
  const board = parse(good) as Raw;
  change(board);
  return generateBoard(stringify(board)).problems.map(({ element, message, fix }) => {
    expect(fix).toMatch(/^[A-Z].+\.$/s);
    return `${element} ${message}`;
  });
}

test("the example has no problems", () => {
  expect(generateBoard(good).problems).toEqual([]);
});

test.each<[string, (board: Raw) => unknown, string]>([
  ["four bullets", (b) => (b.shapes["memory"] = { title: "M", bullets: ["a", "b", "c", "d"] }), 'shape "memory" has more than three bullets.'],
  ["a colour on a shape", (b) => (b.shapes["tools"] = { title: "T", color: "red" }), 'shape "tools" sets a colour by hand ("color").'],
  ["a fill on a frame", (b) => (b.frames[0] = { ...b.frames[0], fill: "pink" }), 'frame "loop" sets a colour by hand ("fill").'],
  ["an unknown setting", (b) => (b.shapes["tools"] = { title: "T", shape: "round" }), 'shape "tools" has an unknown setting: "shape".'],
  ["an unknown kind", (b) => (b.shapes["tools"] = { title: "T", kind: "cloud" }), 'shape "tools" has an unknown kind.'],
  ["another text size", (b) => (b.shapes["note"] = { kind: "note", text: "x", size: 18 }), 'shape "note" has a text size other than 16, 20 or 28.'],
  ["an arrow without a label", (b) => delete b.arrows[1]?.["label"], 'arrow "agent -> tools" has no label.'],
  ["an empty label", (b) => (b.arrows[1] = { from: "agent", to: "tools", label: " " }), 'arrow "agent -> tools" has an empty text.'],
  ["an empty title", (b) => (b.shapes["tools"] = { title: null }), 'shape "tools" has a missing or unreadable text.'],
  ["a character outside the font", (b) => (b.shapes["tools"] = { title: "a → b" }), 'shape "tools" uses "→", which the hand-drawn font does not have.'],
  ["a shape without a place", (b) => (b.shapes["extra"] = { title: "E" }), 'shape "extra" is not placed.'],
  ["a place without a shape", (b) => (b.grid[1] = ". memory ghost reply"), 'grid names "ghost", which is not a shape.'],
  ["uneven rows", (b) => (b.grid[1] = ". memory note"), "grid has rows of different lengths."],
  ["a shape in two corners", (b) => (b.grid[1] = "tools memory note reply"), 'grid spreads "tools" over cells that are not a block.'],
  ["an arrow to nowhere", (b) => (b.arrows[1] = { from: "agent", to: "ghost", label: "x" }), 'arrow "agent -> ghost" points at "ghost", which is not a shape.'],
  ["the same arrow twice", (b) => b.arrows.push({ from: "agent", to: "tools", label: "x" }), 'arrow "agent -> tools" is drawn twice.'],
  ["too many arrows", (b) => (b.arrows = Array.from({ length: 17 }, () => ({ from: "agent", to: "tools", label: "x" }))), "board has more than 16 arrows."],
  ["a shape no stage shows", (b) => b.stages[3]?.show.pop(), 'shape "note" never appears.'],
  ["a shape two stages show", (b) => b.stages[3]?.show.push("agent"), 'stage 4 shows "agent" again.'],
  ["a stage with an unknown name", (b) => b.stages[3]?.show.push("ghost"), 'stage 4 shows "ghost", which does not exist.'],
  ["an arrow before its ends", (b) => { b.arrows[1] = { ...b.arrows[1], id: "early" }; b.stages[0]?.show.push("early"); }, 'arrow "agent -> tools" appears before both its ends.'],
  ["following a missing tile", (b) => (b.shapes["tools"] = { title: "T", tiles: ["a"], follow: 2 }), 'shape "tools" follows tile 2, which it does not have.'],
])("refuses %s", (_name, change, message) => {
  expect(problemsAfter(change)).toContain(message);
});

test("a file that is not YAML gets a readable problem", () => {
  expect(generateBoard("id: [").problems[0]?.element).toBe("board");
  expect(generateBoard("").problems.length).toBeGreaterThan(0);
});

test("a frame that covers a stranger is refused with a way out", () => {
  const problems = problemsAfter((b) => (b.frames[0] = { ...b.frames[0], around: ["agent", "reply"] }));
  expect(problems).toContain('frame "loop" also covers "tools".');
});

test("a frame title wider than its frame is refused", () => {
  const title = "A title that goes on for much longer than the frame it belongs to";
  const problems = problemsAfter((b) => (b.frames[0] = { ...b.frames[0], title, around: ["memory"] }));
  expect(problems).toContain('frame "loop" has a title wider than the frame.');
});

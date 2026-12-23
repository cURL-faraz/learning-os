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
  ["an empty title", (b) => (b.shapes["tools"] = { title: ["a"] }), 'shape "tools" has a missing or unreadable text.'],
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
  ["one bullet that is not in a list", (b) => (b.shapes["tools"] = { title: "T", bullets: "one thing" }), 'shape "tools" has bullets that are not a list.'],
  ["tiles that are not a list", (b) => (b.shapes["tools"] = { title: "T", tiles: "one" }), 'shape "tools" has tiles that are not a list.'],
  ["dots that are not a number", (b) => (b.shapes["tools"] = { title: "T", dots: "many" }), 'shape "tools" has a "dots" that is not a whole number from 1 to 6.'],
  ["a frame without an id", (b) => delete b.frames[0]?.["id"], "frame 1 has no id."],
  ["no stages", (b) => delete (b as Partial<Raw>).stages, "board has no stages."],
  ["a grid that is not a list", (b) => ((b as Record<string, unknown>)["grid"] = "a b"), "grid has rows that are not a list."],
  ["no grid", (b) => delete (b as Partial<Raw>).grid, "grid has no rows."],
  ["a shape written as text", (b) => ((b.shapes as Record<string, unknown>)["tools"] = "Tools"), 'shape "tools" is not a block of settings.'],
  ["an arrow without an end", (b) => delete b.arrows[1]?.["to"], 'arrow "agent -> ?" does not say where it ends.'],
  ["a shape id with a colon", (b) => { b.shapes["a:b"] = { title: "T" }; }, 'shape "a:b" has an id that is not simple.'],
  ["following a missing tile", (b) => (b.shapes["tools"] = { title: "T", tiles: ["a"], follow: 2 }), 'shape "tools" follows tile 2, which it does not have.'],
])("refuses %s", (_name, change, message) => {
  expect(problemsAfter(change)).toContain(message);
});

test.each([
  ["one bullet", good.replace("bullets: [picks the next step]", "bullets: one thing"), "has bullets that are not a list."],
  ["a grid that is not a list", good.replace(/grid:\n.*\n.*\n/, "grid: a b\n"), "has rows that are not a list."],
  ["an unknown alias", good.replace("id: agent-loop", "id: *nope"), 'uses a YAML alias, "*nope".'],
  ["an alias bomb", `a: &a [x, x]\nb: &b [*a, *a]\nc: &c [*b, *b]\n${good}`, 'uses a YAML alias, "*a".'],
])("%s gives one clear message", (_name, yaml, message) => {
  expect(yaml).not.toBe(good);
  expect(generateBoard(yaml).problems.map((problem) => problem.message)).toEqual([message]);
});

test("text is drawn exactly as it is written, also when it looks like a number", () => {
  const written = ["0.90", "1.0", "007", "1e3", "0x1F", "true"];
  const { files, problems } = generateBoard(`
id: numbers
title: 1.50
goal: 2.0
source: 3.10
grid: [a b n]
shapes:
  a: { title: 4.00, tiles: [${written.join(", ")}], bullets: [5.0, +6] }
  b: { title: null, dots: 2, follow: 2 }
  n: { kind: note, text: 08, size: 20 }
frames: [{ id: f, kind: loop, title: 9.0, around: [a] }]
arrows: [{ from: a, to: b, label: 10.0 }]
stages: [{ title: 11.0, text: 12.0, show: [a, b, n, f] }]`);
  expect(problems).toEqual([]);
  const drawn = [...(files?.light ?? "").matchAll(/<text [^>]*>([^<]*)</g)].map(([, text]) => text);
  expect(drawn).toEqual(expect.arrayContaining([...written, "2.0", "Source: 3.10", "4.00", "- 5.0", "- +6", "null", "08", "9.0", "10.0"]));
  expect(files?.light).toContain('<title id="numbers-title">1.50</title>');
  expect(files?.light).toContain('data-title="11.0" data-text="12.0"');
});

const lines = (yaml: string) => {
  const { files, problems, warnings } = generateBoard(yaml);
  const say = (list: typeof problems) => list.map(({ element, message, fix }) => `${element} ${message} ${fix}`);
  return { files, problems: say(problems), warnings: say(warnings) };
};
const row = (ids: string[], shapes = "", rest = "") => `
id: b
title: B
goal: Goal
grid: [${ids.join(" ")}]
shapes: { ${ids.map((id) => `${id}: { title: A title of some length }`).join(", ")}${shapes} }
${rest}
stages: [{ title: t, text: t, show: [${ids.join(", ")}] }]`;

test("a board with too many columns names its widest row and sends the author to a second one", () => {
  const [problem] = lines(row(["a", "b", "c", "d", "e", "f", "g"])).problems;
  expect(problem).toMatch(/^board is \d+ wide; the limit is 1500\. Its widest row has 7 shapes: "a", "b", .*"g"\. Continue on a second row, or make two boards\.$/);
});

test("a board with one very wide shape names that shape, and no second row", () => {
  const tiles = Array.from({ length: 6 }, () => "a tile with a long text in it").join(", ");
  const [problem] = lines(`
id: b
title: B
goal: Goal
grid: [a b]
shapes: { a: { title: A }, b: { title: B, tiles: [${tiles}] } }
stages: [{ title: t, text: t, show: [a, b] }]`).problems;
  expect(problem).toMatch(/^board is \d+ wide; the limit is 1500\. Its widest shape is "b" with \d+\. Use fewer or shorter tiles in it\.$/);
});

test("a stage that is too wide for a phone gets a warning, and the board is still made", () => {
  const { files, warnings } = lines(row(["a", "b", "c"]));
  expect(files).toBeDefined();
  expect(warnings).toEqual(['Stage 1 does not fit a phone: "a", "b", "c". Show these in two stages or place them below each other.']);
  expect(lines(row(["a", "b"])).warnings).toEqual([]);
});

test("a new arrow that is named in a stage has to fit the phone too", () => {
  const board = (show: string) => `
id: b
title: B
goal: Goal
grid: [a b c d]
shapes: { a: { title: A }, b: { title: B }, c: { title: C }, d: { title: D } }
arrows: [{ id: late, from: a, to: b, label: goes }]
stages: [{ title: t, text: t, show: [a, b] }, { title: t, text: t, show: [${show}] }]`;
  expect(lines(board("c, d")).warnings).toEqual([]);
  expect(lines(board("c, d, late")).warnings[0]).toMatch(/^Stage 2 does not fit a phone: "c", "d", "late"\./);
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

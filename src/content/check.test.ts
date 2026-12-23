import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { z } from "zod";
import { writeVault, type VaultFiles } from "../../tests/support/vault";
import { checkVault } from "./index";

const node = (id: string, lesson?: string) =>
  `{ id: ${id}, title: T, depth: deep, minutes: 5, difficulty: 1${lesson ? `, lesson: ${lesson}` : ""} }`;
const roadmap = (id: string, ...nodes: string[]) =>
  `id: ${id}\ntitle: T\nlayers:\n  - { id: l, title: L, nodes: [${nodes.join(", ")}] }\n`;
const lesson = (id: string, body: string) =>
  `---\nid: ${id}\ntitle: T\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n## Step\n\nText.\n\n${body}`;
const block = (type: string, yaml: string) => `\`\`\`los:${type}\n${yaml}\n\`\`\`\n`;
const question = (id: string, nodes: string) =>
  block("question", `id: ${id}\nkind: short\nprompt: P\nanswer: A\nexplanation: E\nnodes: [${nodes}]`);
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0"/></svg>';
const board = (id: string, light = svg): VaultFiles => ({
  [`Boards/${id}.board.yaml`]: `id: ${id}\n`,
  [`Boards/${id}.light.svg`]: light,
  [`Boards/${id}.dark.svg`]: svg,
});

async function report(files: VaultFiles) {
  const { problems } = await checkVault(await writeVault(files));
  return problems.map(({ file, line, message }) => `${file}:${line} ${message}`);
}

test("the fixture vault has nothing to fix", async () => {
  expect(await checkVault("fixtures/vault")).toMatchObject({ errors: 0, warnings: 0 });
});

test("ids that point nowhere are reported where they are used", async () => {
  const files = {
    "Roadmaps/r.yaml": roadmap("r", node("a", "one"), node("b", "ghost")),
    "Lessons/one/lesson.md": lesson("one", block("board", "id: ghost") + question("q", "a, ghost")),
  };
  expect(await report(files)).toEqual([
    'Lessons/one/lesson.md:15 The board "ghost" does not exist.',
    'Lessons/one/lesson.md:23 The node "ghost" is in no roadmap.',
    'Roadmaps/r.yaml:4 The lesson "ghost" does not exist.',
  ]);
});

test("a lesson with its own errors is not also called missing", async () => {
  const files = { "Roadmaps/r.yaml": roadmap("r", node("a", "one")), "Lessons/one/lesson.md": lesson("one", "# X") };
  expect(await report(files)).toEqual(["Lessons/one/lesson.md:14 A # heading has no place in a lesson."]);
});

test("two roadmaps may share a node; two lessons may not share a question id", async () => {
  const files = {
    "Roadmaps/r.yaml": roadmap("r", node("a")),
    "Roadmaps/s.yaml": roadmap("s", node("a")),
    "Lessons/one/lesson.md": lesson("one", question("q", "a")),
    "Lessons/two/lesson.md": lesson("two", question("q", "a")),
  };
  expect(await report(files)).toEqual([
    'Lessons/two/lesson.md:15 The question id "q" is already used in Lessons/one/lesson.md.',
  ]);
});

test("a board needs its description and both SVGs", async () => {
  const files = Object.entries(board("b")).filter(([file]) => !file.endsWith("dark.svg"));
  expect(await report({ ...Object.fromEntries(files), "Lessons/one/lesson.md": lesson("one", block("board", "id: b")) })).toEqual([
    "Boards/b.dark.svg:1 This file of the board is missing.",
  ]);
});

test("a board description must be YAML with the board's own id", async () => {
  expect(await report({ ...board("b"), "Boards/b.board.yaml": "title: T\nid: other\n" })).toEqual([
    'Boards/b.board.yaml:2 The id "other" does not match the name "b".',
  ]);
  expect(await report({ ...board("b"), "Boards/b.board.yaml": "id: [open\n" })).toContainEqual(
    expect.stringMatching(/^Boards\/b\.board\.yaml:\d This is not valid YAML/),
  );
});

test("a roadmap that cannot be read does not make its nodes unknown elsewhere", async () => {
  const one = lesson("one", question("q", "a"));
  for (const broken of ["title: a: b", "id: r\ntitle: T\nlayers:\n  - { id: l, title: L, nodes: [loose, { id: a }] }"]) {
    const problems = await report({ "Roadmaps/r.yaml": broken, "Lessons/one/lesson.md": one });
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.filter((text) => !text.startsWith("Roadmaps/r.yaml"))).toEqual([]);
  }
});

test("a node shared by two roadmaps has one lesson", async () => {
  const files = {
    "Roadmaps/r.yaml": roadmap("r", node("a", "one"), node("b", "one")),
    "Roadmaps/s.yaml": roadmap("s", node("a", "two"), node("b", "one")),
    "Lessons/one/lesson.md": lesson("one", ""),
    "Lessons/two/lesson.md": lesson("two", ""),
  };
  expect(await report(files)).toEqual([
    'Roadmaps/s.yaml:4 The node "a" has the lesson "two" here, but "one" in Roadmaps/r.yaml.',
  ]);
});

test("files the app does not read are pointed out", async () => {
  const good = { "Roadmaps/r.yaml": roadmap("r", node("a")) };
  const ignored = [
    "Boards/b.board.yml",
    "Boards/b.svg",
    "Lessons/flat.md",
    "Lessons/one/Lesson.md",
    "Lessons/one/more/lesson.md",
    "Roadmaps/s.yml",
    "boards2/x.md",
    "Notes/x.md",
    "Boards/.hidden.md",
    "Boards/b.excalidraw",
  ];
  const { problems, errors } = await checkVault(
    await writeVault({ ...good, ...Object.fromEntries(ignored.map((file) => [file, "junk"])) }),
  );
  expect(errors).toBe(0);
  expect(problems.map(({ file }) => file)).toEqual(ignored.slice(0, 6));
  expect(problems[0]).toMatchObject({ severity: "warning", message: "The app does not read this file." });
});

test("a file that is too large or not text is one problem, and the rest is read", async () => {
  const files = {
    "Roadmaps/r.yaml": roadmap("r", node("a", "big"), node("b", "odd")),
    "Lessons/big/lesson.md": "x".repeat(300_000),
    "Lessons/odd/lesson.md": new Uint8Array([0xff, 0xfe]),
    "Lessons/one/lesson.md": lesson("one", ""),
  };
  expect(await report(files)).toEqual([
    "Lessons/big/lesson.md:1 This file is larger than 256 KB.",
    "Lessons/odd/lesson.md:1 This file is not UTF-8 text.",
  ]);
});

const inSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
test.each([
  ["Boards/b.light.svg", inSvg("&".repeat(200_000))],
  ["Boards/b.light.svg", inSvg("<b/>\n".repeat(50_000))],
  ["Roadmaps/x.yaml", Array.from({ length: 25_000 }, (_, index) => `k${index}: 1`).join("\n")],
  ["Roadmaps/x.yaml", `{${Array.from({ length: 30_000 }, (_, index) => `k${index}`).join(",")}}`],
  ["Lessons/x/lesson.md", lesson("x", Array.from({ length: 9_000 }, (_, index) => `[a](javascript:${index})`).join("\n"))],
])("a hostile %s is refused quickly, with a bounded list, and hides nothing else", async (file, text) => {
  const folder = await writeVault({ ...board("b"), "Lessons/one/lesson.md": lesson("one", "# X"), [file]: text });
  // Far above what it takes, for a busy machine; comparing everything with everything takes minutes.
  const start = performance.now();
  const { problems } = await checkVault(folder);
  expect(performance.now() - start).toBeLessThan(5_000);
  const own = problems.filter((problem) => problem.file === file);
  expect(own.length).toBeGreaterThan(99);
  expect(own.length).toBeLessThan(110);
  expect(problems.map((problem) => problem.file)).toContain("Lessons/one/lesson.md");
});

test("a board of about 1 MB is read", async () => {
  const path = `<path d="${"M20.13 40.55 C100.12 40.1 100.9 80.2 20.7 80.1 ".repeat(6)}" stroke="#000"/>\n`;
  expect(await report(board("b", inSvg(path.repeat(3_000))))).toEqual([]);
});

test.each([
  ["<svg><script>alert(1)</script></svg>", "<script> is not allowed"],
  ["<svg>\n<foreignObject/></svg>", ":2 <foreignObject> is not allowed"],
  ["<svg><style>*{}</style></svg>", "<style> is not allowed"],
  ['<svg><image href="https://example.com/a.png"/></svg>', "<image> is not allowed"],
  ['<svg onload="alert(1)"></svg>', "attribute onload"],
  ['<svg><g style="fill:red"/></svg>', "attribute style"],
  ['<svg><path fill="url(https://example.com/a)"/></svg>', "attribute fill"],
  ['<svg><path fill="u\\72l(https://example.com/a)"/></svg>', "attribute fill"],
  ['<svg><path fill="&#117;rl(//example.com)"/></svg>', "attribute fill"],
  ['<!DOCTYPE svg [<!ENTITY x "y">]><svg/>', "not a readable SVG tag"],
  ["<svg><text>&x;</text></svg>", '"&x;" is not a character'],
  ["<svg></svg><svg></svg>", "exactly one <svg>"],
  ["<svg><g></svg>", "closes nothing"],
  ["<svg><g>", "cut off"],
  ["<svg>\n<text>a\n\n&x;</text></svg>", ":4 \"&x;\" is not a character"],
  ["", "cut off or empty"],
])("board SVG %j is refused", async (light, message) => {
  expect(await report(board("b", light))).toContainEqual(expect.stringContaining(message));
});

test("another list of scene types can be used", async () => {
  const body = block("scene", "type: dial\nprops: { max: high }");
  const folder = await writeVault({ "Lessons/one/lesson.md": lesson("one", body) });
  const messages = async (scenes?: Parameters<typeof checkVault>[1]) =>
    (await checkVault(folder, scenes)).problems.map(({ message }) => message);
  expect(await messages()).toEqual(['Unknown scene type "dial".']);
  expect(await messages({ dial: z.strictObject({ max: z.number() }) })).toEqual(['"max" must be a number.']);
});

test("the command prints each problem with its fix, and fails only on errors", async () => {
  const { scripts } = JSON.parse(await readFile("package.json", "utf8")) as { scripts: Record<string, string> };
  const [command = "", ...args] = (scripts["content:check"] ?? "").split(" ");
  const run = (folder: string) =>
    promisify(execFile)(`node_modules/.bin/${command}`, [...args, folder]).then(
      ({ stdout }) => ({ code: 0, stdout, stderr: "" }),
      (error: unknown) => error as { code: number; stdout: string; stderr: string },
    );
  const long = "word ".repeat(91);
  const warned = await writeVault({ "Lessons/one/lesson.md": lesson("one", long) });
  const broken = await writeVault({ "Lessons/one/lesson.md": lesson("one", block("board", "id: b")) });

  expect(await run(warned)).toMatchObject({ code: 0, stdout: expect.stringContaining("0 errors, 1 warning.") as string });
  expect(await run(broken)).toMatchObject({
    code: 1,
    stdout: `Lessons/one/lesson.md:15  error
  The board "b" does not exist.
  Fix: Add Boards/b.board.yaml and generate its SVGs, or correct the id.

1 file checked: 1 error, 0 warnings.
`,
  });
  expect(await run("/no/such/vault")).toMatchObject({ code: 2, stderr: "The folder /no/such/vault does not exist.\n" });
}, 30_000);

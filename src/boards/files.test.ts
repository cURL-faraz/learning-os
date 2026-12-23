import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test, vi } from "vitest";
import { stubEnv } from "../../tests/support/env";
import { generateBoard } from "./generate";
import { palette } from "./palette";
import { readBoard } from "./read-board";

const folder = "fixtures/vault/Boards";
const examples = ["agent-loop", "queue-flow", "two-searches"];

async function filesOf(id: string) {
  const { files, problems } = generateBoard(await readFile(path.join(folder, `${id}.board.yaml`), "utf8"));
  if (!files) throw new Error(JSON.stringify(problems));
  return files;
}

test.each(examples)("%s: the committed files are what its description gives, byte for byte", async (id) => {
  const files = await filesOf(id);
  for (const [ending, content] of [["excalidraw", files.excalidraw], ["light.svg", files.light], ["dark.svg", files.dark]] as const) {
    expect(await readFile(path.join(folder, `${id}.${ending}`), "utf8"), `${id}.${ending}: run npm run boards -- fixtures/vault`).toBe(content);
  }
});

interface Element {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fontFamily?: number;
  containerId?: string | null;
  boundElements: { id: string; type: string }[];
  points?: [number, number][];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
}

test.each(examples)("%s: the Excalidraw file binds text to shapes and arrows at both ends", async (id) => {
  const scene = JSON.parse((await filesOf(id)).excalidraw) as { type: string; version: number; elements: Element[] };
  expect(scene).toMatchObject({ type: "excalidraw", version: 2, appState: { viewBackgroundColor: "#ffffff" }, files: {} });
  const byId = new Map(scene.elements.map((element) => [element.id, element]));
  expect(byId.size).toBe(scene.elements.length);

  const arrows = scene.elements.filter(({ type }) => type === "arrow");
  expect(arrows.length).toBeGreaterThan(1);
  for (const arrow of arrows) {
    for (const [binding, end] of [[arrow.startBinding, arrow.points?.[0]], [arrow.endBinding, arrow.points?.at(-1)]] as const) {
      const shape = byId.get(binding?.elementId ?? "");
      if (!shape || !end) throw new Error(`${arrow.id} is loose`);
      expect(["rectangle", "ellipse", "diamond"]).toContain(shape.type);
      expect(shape.boundElements).toContainEqual({ type: "arrow", id: arrow.id });
      const [x, y] = [arrow.x + end[0], arrow.y + end[1]];
      expect(x).toBeGreaterThanOrEqual(shape.x - 20);
      expect(x).toBeLessThanOrEqual(shape.x + shape.width + 20);
      expect(y).toBeGreaterThanOrEqual(shape.y - 20);
      expect(y).toBeLessThanOrEqual(shape.y + shape.height + 20);
    }
    expect(arrow.boundElements).toHaveLength(1);
  }
  for (const text of scene.elements.filter(({ type }) => type === "text")) {
    expect(text.fontFamily).toBe(5);
    if (text.containerId) expect(byId.get(text.containerId)?.boundElements).toContainEqual({ type: "text", id: text.id });
  }
});

test.each(examples)("%s: the SVG has a name, a description, and only its own colours", async (id) => {
  const { light, dark } = await filesOf(id);
  for (const [svg, theme] of [[light, "light"], [dark, "dark"]] as const) {
    expect(svg).toMatch(new RegExp(`aria-labelledby="${id}-title ${id}-desc"`));
    expect(svg).toMatch(/<title id="[\w-]+">[^<]+<\/title>\n<desc id="[\w-]+">[^<]{100,}<\/desc>/);
    expect(svg).toContain('font-family="Excalifont, cursive"');
    expect(svg).not.toMatch(/<(script|style|image|a|use|foreignObject)\b|\son\w+=|href|url\(/i);
    expect(svg.length).toBeLessThan(90_000);
    const known = new Set<string>(Object.values(palette).map((colour) => colour[theme]));
    expect([...svg.matchAll(/#[0-9a-f]{6}/g)].map(([hex]) => hex).filter((hex) => !known.has(hex))).toEqual([]);
  }
});

test("no name an author gives can take the id of something else", () => {
  const { files, problems } = generateBoard(`
id: names
title: Names
goal: Any id may be used.
source: made up for the tests
grid: [goal source title, goal-line goal-title goal-to-b]
shapes:
  goal: { title: One, bullets: [first] }
  source: { kind: store, title: Two }
  title: { title: Three, tiles: [a, b] }
  goal-line: { title: Four }
  goal-title: { title: Five }
  goal-to-b: { title: Six }
frames: [{ id: goal-bullets, kind: loop, title: Seven, around: [goal, goal-line] }]
arrows: [{ from: goal, to: source, label: one }, { from: goal-line, to: goal-title, label: two }]
stages: [{ title: t, text: t, show: [goal, source, title, goal-line, goal-title, goal-to-b, goal-bullets] }]`);
  expect(problems).toEqual([]);
  const { elements } = JSON.parse(files?.excalidraw ?? "") as { elements: Element[] };
  const byId = new Map(elements.map((element) => [element.id, element]));
  expect(byId.size).toBe(elements.length);
  const holderOf = (text: string) => byId.get(elements.find((element) => element.text === text)?.containerId ?? "")?.type;
  expect(["One", "Two", "Six", "one"].map(holderOf)).toEqual(["rectangle", "rectangle", "rectangle", "arrow"]);
  for (const { startBinding, endBinding } of elements.filter(({ type }) => type === "arrow")) {
    expect([startBinding, endBinding].map((end) => byId.get(end?.elementId ?? "")?.type)).toEqual(["rectangle", "rectangle"]);
  }
});

test.each(examples)("%s: the vault reader lets both SVGs through, and they still give the same board", async (id) => {
  vi.resetModules();
  stubEnv({ VAULT_FOLDER: "fixtures/vault" });
  const { getBoard } = await import("@/content");
  const [board, { light, dark }] = [await getBoard(id), await filesOf(id)];
  const plain = readBoard(light);
  expect(plain).toMatchObject({ ok: true, board: { id } });
  expect(board?.light).not.toBe(light);
  for (const svg of [board?.light, board?.dark, dark]) expect(readBoard(svg ?? "")).toEqual(plain);
});

test("board files and the app agree on every colour", async () => {
  const tokens = await readFile("src/app/tokens.css", "utf8");
  for (const { token, light, dark } of Object.values(palette)) {
    expect(tokens).toContain(`--color-${token}: light-dark(${light}, ${dark});`);
  }
});

test("a warning does not fail the command", async () => {
  const vault = await mkdtemp(path.join(tmpdir(), "learning-os-boards-"));
  try {
    await cp(path.join(folder, "two-searches.board.yaml"), path.join(vault, "Boards/two-searches.board.yaml"));
    const { stderr, stdout } = await promisify(execFile)("npx", ["tsx", "src/boards/command.ts", vault]);
    expect(stderr).toContain('two-searches.board.yaml: Warning: Stage 1 does not fit a phone: "query", "words", "index", "found".\n  Fix: Show these in two stages');
    expect(stdout).toContain("Boards/two-searches: .excalidraw, .light.svg, .dark.svg");
  } finally {
    await rm(vault, { recursive: true });
  }
});

test("the command writes good boards, names the problems of a bad one, and leaves its files alone", async () => {
  const vault = await mkdtemp(path.join(tmpdir(), "learning-os-boards-"));
  try {
    for (const id of examples) await cp(path.join(folder, `${id}.board.yaml`), path.join(vault, "Boards", `${id}.board.yaml`));
    const good = await readFile(path.join(folder, "agent-loop.board.yaml"), "utf8");
    await writeFile(path.join(vault, "Boards/broken.board.yaml"), good.replace("id: agent-loop", "id: broken").replace("label: call", 'label: ""'));
    await writeFile(path.join(vault, "Boards/broken.light.svg"), "old");
    await writeFile(path.join(vault, "Boards/alias.board.yaml"), good.replace("id: agent-loop", "id: *nope"));
    await mkdir(path.join(vault, "Boards/folder.board.yaml"));
    const run = promisify(execFile)("npx", ["tsx", "src/boards/command.ts", vault]);
    const failure = (await run.catch((error: unknown) => error)) as { code: number; stderr: string };
    expect(failure.code).toBe(1);
    expect(failure.stderr).toMatch(/Boards\/broken\.board\.yaml: arrow "agent -> tools" has an empty text\.\n {2}Fix: /);
    expect(failure.stderr).toMatch(/Boards\/alias\.board\.yaml: board uses a YAML alias, "\*nope"\.\n {2}Fix: /);
    expect(failure.stderr).toMatch(/Boards\/folder\.board\.yaml: board could not be made: EISDIR/);
    expect(await readFile(path.join(vault, "Boards/broken.light.svg"), "utf8")).toBe("old");
    expect((await readdir(path.join(vault, "Boards"))).filter((name) => name.startsWith("two-searches")).sort()).toEqual([
      "two-searches.board.yaml",
      "two-searches.dark.svg",
      "two-searches.excalidraw",
      "two-searches.light.svg",
    ]);
  } finally {
    await rm(vault, { recursive: true });
  }
});

import { execFile } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { generateBoard } from "./generate";
import { palette } from "./palette";

const folder = "fixtures/vault/Boards";
const examples = ["agent-loop", "two-searches"];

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
  expect(arrows.length).toBeGreaterThan(5);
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
    expect(svg.length).toBeLessThan(80_000);
    const known = new Set<string>(Object.values(palette).map((colour) => colour[theme]));
    expect([...svg.matchAll(/#[0-9a-f]{6}/g)].map(([hex]) => hex).filter((hex) => !known.has(hex))).toEqual([]);
  }
});

test("board files and the app agree on every colour", async () => {
  const tokens = await readFile("src/app/tokens.css", "utf8");
  for (const { token, light, dark } of Object.values(palette)) {
    expect(tokens).toContain(`--color-${token}: light-dark(${light}, ${dark});`);
  }
});

test("the command writes good boards, names the problems of a bad one, and leaves its files alone", async () => {
  const vault = await mkdtemp(path.join(tmpdir(), "learning-os-boards-"));
  try {
    for (const id of examples) await cp(path.join(folder, `${id}.board.yaml`), path.join(vault, "Boards", `${id}.board.yaml`));
    const good = await readFile(path.join(folder, "agent-loop.board.yaml"), "utf8");
    await writeFile(path.join(vault, "Boards/broken.board.yaml"), good.replace("id: agent-loop", "id: broken").replace("label: call", 'label: ""'));
    await writeFile(path.join(vault, "Boards/broken.light.svg"), "old");
    const run = promisify(execFile)("npx", ["tsx", "src/boards/command.ts", vault]);
    await expect(run).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/Boards\/broken\.board\.yaml: arrow "agent -> tools" has an empty text\.\n {2}Fix: /) as string,
    });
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

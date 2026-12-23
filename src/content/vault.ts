import { parseLesson, type ParsedFile } from "./lesson";
import { ContentError, type Problem } from "./problems";
import { parseRoadmap } from "./roadmap";
import { knownScenes, type Lesson, type Roadmap, type SceneTypes } from "./schemas";
import type { Snapshot } from "./snapshot";
import { readBoardSvg } from "./svg";

export interface Board {
  id: string;
  /** The board description, as YAML text. */
  description: string;
  /** SVG for each theme, safe to insert in a page. */
  light: string;
  dark: string;
}

/** A parsed snapshot. Reading an unknown id gives undefined; reading a broken file throws `ContentError`. */
export interface Vault {
  version: string;
  /** Everything there is to fix or improve, sorted by file and line. */
  problems: readonly Problem[];
  fileCount: number;
  roadmap: (id: string) => Roadmap | undefined;
  roadmaps: () => Roadmap[];
  lesson: (id: string) => Lesson | undefined;
  board: (id: string) => Board | undefined;
}

export function parseVault(snapshot: Snapshot, scenes: SceneTypes = knownScenes): Vault {
  const roadmaps = new Map<string, ParsedFile<Roadmap>>();
  const lessons = new Map<string, ParsedFile<Lesson>>();
  const boards = new Map<string, ParsedFile<Board>>();
  const byFile = new Map<string, ParsedFile<unknown>>();

  for (const [file, text] of snapshot.files) {
    const [folder, rest] = split(file);
    if (folder === "Roadmaps") {
      const parsed = parseRoadmap(text, file);
      roadmaps.set(rest.replace(/\.yaml$/, ""), parsed);
      byFile.set(file, parsed);
    } else if (folder === "Lessons") {
      const parsed = parseLesson(text, file, scenes);
      lessons.set(rest.replace(/\/lesson\.md$/, ""), parsed);
      byFile.set(file, parsed);
    } else {
      const id = rest.replace(/\.(board\.yaml|light\.svg|dark\.svg)$/, "");
      if (!boards.has(id)) boards.set(id, readBoard(id, snapshot.files));
    }
  }

  const problems = [...byFile.values(), ...boards.values()].flatMap((parsed) => parsed.problems);
  const nodes = new Set([...roadmaps.values()].flatMap(({ defines }) => defines.map(({ id }) => id)));
  const owners = new Map<string, string>();
  for (const [file, { uses, defines }] of byFile) {
    const add = (line: number, message: string, fix: string) => {
      problems.push({ severity: "error", file, line, message, fix });
    };
    for (const { kind, id, line } of uses) {
      if (kind === "lesson" && !lessons.has(id)) {
        const fix = `Add Lessons/${id}/lesson.md, correct the id, or remove the field until the lesson exists.`;
        add(line, `The lesson "${id}" does not exist.`, fix);
      }
      if (kind === "board" && !boards.has(id)) {
        const fix = `Add Boards/${id}.board.yaml and generate its SVGs, or correct the id.`;
        add(line, `The board "${id}" does not exist.`, fix);
      }
      if (kind === "node" && !nodes.has(id)) {
        add(line, `The node "${id}" is in no roadmap.`, "Correct the id, or add the node to a roadmap.");
      }
    }
    // Attempts and answers are saved by id. Nodes are left out: two roadmaps may share one.
    for (const { kind, id, line } of defines) {
      if (kind === "node") continue;
      const owner = owners.get(`${kind} ${id}`);
      if (owner) add(line, `The ${kind} id "${id}" is already used in ${owner}.`, `Give every ${kind} its own id.`);
      else owners.set(`${kind} ${id}`, file);
    }
  }
  problems.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));

  return {
    version: snapshot.version,
    problems,
    fileCount: snapshot.files.size,
    roadmap: (id) => valueOf(roadmaps.get(id)),
    roadmaps() {
      const parsed = [...roadmaps.values()];
      const good = parsed.flatMap(({ value }) => value ?? []);
      if (!good.length && parsed.length) throw new ContentError(parsed.flatMap((file) => file.problems));
      return good;
    },
    lesson: (id) => valueOf(lessons.get(id)),
    board: (id) => valueOf(boards.get(id)),
  };
}

function split(file: string): [string, string] {
  const slash = file.indexOf("/");
  return [file.slice(0, slash), file.slice(slash + 1)];
}

function valueOf<T>(parsed: ParsedFile<T> | undefined): T | undefined {
  if (parsed && !parsed.value) throw new ContentError(parsed.problems);
  return parsed?.value;
}

function readBoard(id: string, files: Snapshot["files"]): ParsedFile<Board> {
  const problems: Problem[] = [];
  const read = (extension: string) => {
    const file = `Boards/${id}.${extension}`;
    const text = files.get(file);
    if (text === undefined) {
      const fix =
        extension === "board.yaml" ? "Add the board description, or remove its SVGs." : "Generate the board's SVGs.";
      problems.push({ severity: "error", file, line: 1, message: "This file of the board is missing.", fix });
    }
    return { file, text };
  };
  const svg = (theme: string) => {
    const { file, text } = read(`${theme}.svg`);
    if (text === undefined) return undefined;
    const result = readBoardSvg(text, file);
    problems.push(...result.problems);
    return result.svg;
  };
  const description = read("board.yaml").text;
  const light = svg("light");
  const dark = svg("dark");
  const complete = description !== undefined && light !== undefined && dark !== undefined;
  return {
    value: complete ? { id, description, light, dark } : undefined,
    problems,
    uses: [],
    defines: [],
  };
}

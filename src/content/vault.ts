import { parseLesson } from "./lesson";
import { checkFileName, parseFile, type Definition, type ParsedFile } from "./parsed-file";
import { contain, ContentError, FileProblems, MAX_PROBLEMS, type Problem } from "./problems";
import { parseRoadmap } from "./roadmap";
import { boardDescriptionSchema, knownScenes, type Lesson, type Roadmap, type SceneTypes } from "./schemas";
import { maxKilobytes, type Snapshot } from "./snapshot";
import { readBoardSvg } from "./svg";
import { readYaml } from "./yaml";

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
  /** At least one roadmap has a mistake that keeps it out of `roadmaps`. */
  hasBrokenRoadmap: boolean;
  roadmap: (id: string) => Roadmap | undefined;
  roadmaps: () => Roadmap[];
  lesson: (id: string) => Lesson | undefined;
  board: (id: string) => Board | undefined;
}

/** Never throws: a file that cannot be read is a problem of its own, and the rest stays readable. */
export function parseVault(snapshot: Snapshot, scenes: SceneTypes = knownScenes): Vault {
  const roadmaps = new Map<string, ParsedFile<Roadmap>>();
  const lessons = new Map<string, ParsedFile<Lesson>>();
  const boards = new Map<string, ParsedFile<Board>>();
  const byFile = new Map<string, ParsedFile<unknown>>();

  const open = <T>(file: string, parse: (text: string, file: string) => ParsedFile<T>): ParsedFile<T> => {
    const text = snapshot.files.get(file);
    if (text !== undefined) return parse(text, file);
    return parseFile<T>(file, ({ problems }) => {
      reportMissing(snapshot, problems);
      return undefined;
    });
  };
  for (const file of [...snapshot.files.keys(), ...snapshot.unreadable.keys()]) {
    const [folder, rest] = split(file);
    if (folder === "Roadmaps") {
      const parsed = open(file, parseRoadmap);
      roadmaps.set(rest.replace(/\.yaml$/, ""), parsed);
      byFile.set(file, parsed);
    } else if (folder === "Lessons") {
      const parsed = open(file, (text) => parseLesson(text, file, scenes));
      lessons.set(rest.replace(/\/lesson\.md$/, ""), parsed);
      byFile.set(file, parsed);
    } else {
      const id = rest.replace(/\.(board\.yaml|light\.svg|dark\.svg)$/, "");
      if (!boards.has(id)) boards.set(id, readBoard(id, snapshot));
    }
  }

  // Which nodes exist is only known when every roadmap could be read.
  const allNodesKnown = [...roadmaps.values()].every(({ complete }) => complete);
  const nodes = new Map<string, { file: string; lesson: Definition["lesson"] }>();
  for (const [file, { defines }] of byFile) {
    for (const { kind, id, lesson } of defines) {
      if (kind === "node" && (!nodes.has(id) || !nodes.get(id)?.lesson)) nodes.set(id, { file, lesson });
    }
  }
  const owners = new Map<string, string>();
  for (const [file, { uses, defines, problems: found }] of byFile) {
    const problems = new FileProblems(file, found);
    contain(problems, () => {
      for (const { kind, id, line } of uses) {
        if (kind === "lesson" && !lessons.has(id)) {
          const fix = `Add Lessons/${id}/lesson.md, correct the id, or remove the field until the lesson exists.`;
          problems.error(line, `The lesson "${id}" does not exist.`, fix);
        }
        if (kind === "board" && !boards.has(id)) {
          const fix = `Add Boards/${id}.board.yaml and generate its SVGs, or correct the id.`;
          problems.error(line, `The board "${id}" does not exist.`, fix);
        }
        if (kind === "node" && allNodesKnown && !nodes.has(id)) {
          problems.error(line, `The node "${id}" is in no roadmap.`, "Correct the id, or add the node to a roadmap.");
        }
      }
      for (const { kind, id, line, lesson } of defines) {
        if (kind === "node") {
          // Roadmaps may share a node, but it is one topic with one lesson.
          const first = nodes.get(id);
          if (lesson && first?.lesson && lesson.id !== first.lesson.id) {
            const message = `The node "${id}" has the lesson "${lesson.id}" here, but "${first.lesson.id}" in ${first.file}.`;
            problems.error(lesson.line, message, "Use the same lesson in both, or give one node another id.");
          }
          continue;
        }
        // Attempts and answers are saved by id.
        const owner = owners.get(`${kind} ${id}`);
        if (owner) problems.error(line, `The ${kind} id "${id}" is already used in ${owner}.`, `Give every ${kind} its own id.`);
        else owners.set(`${kind} ${id}`, file);
      }
    });
  }

  const problems = [...byFile.values(), ...boards.values()].flatMap((parsed) => parsed.problems);
  problems.push(...describeIgnored(snapshot.ignored));
  problems.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1));

  return {
    version: snapshot.version,
    problems,
    fileCount: snapshot.files.size + snapshot.unreadable.size,
    hasBrokenRoadmap: [...roadmaps.values()].some(({ value }) => !value),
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

/** Reports why the text of a file is not there. */
function reportMissing({ unreadable }: Snapshot, problems: FileProblems): void {
  const { file } = problems;
  const reason = unreadable.get(file);
  if (reason === "too large") {
    const fix = file.endsWith(".svg") ? "Split the board into two smaller ones." : "Split it into smaller files.";
    problems.error(1, `This file is larger than ${maxKilobytes(file)} KB.`, fix);
  } else if (reason === "not text") {
    problems.error(1, "This file is not UTF-8 text.", "Save it again with the encoding UTF-8.");
  } else {
    const fix = file.endsWith(".svg") ? "Generate the board's SVGs." : "Add the board description, or remove its SVGs.";
    problems.error(1, "This file of the board is missing.", fix);
  }
}

const expectedNames: Record<string, string> = {
  roadmaps: "A roadmap is Roadmaps/<roadmap-id>.yaml.",
  lessons: "A lesson is Lessons/<lesson-id>/lesson.md.",
  boards: "A board is Boards/<board-id>.board.yaml, with .light.svg and .dark.svg next to it.",
};

/** At most `MAX_PROBLEMS` files, so a short list. */
function describeIgnored(ignored: readonly string[]): Problem[] {
  return ignored.map((file, index) => {
    const isLast = index === MAX_PROBLEMS;
    return {
      severity: "warning",
      file,
      line: 1,
      message: isLast ? "The app does not read this file and others after it." : "The app does not read this file.",
      fix: `${expectedNames[split(file)[0].toLowerCase()] ?? ""} Rename it exactly like that, or move it out of the folder.`,
    };
  });
}

function readBoard(id: string, snapshot: Snapshot): ParsedFile<Board> {
  const read = <T>(extension: string, parse: (text: string, problems: FileProblems) => T | undefined) =>
    parseFile(`Boards/${id}.${extension}`, ({ problems }) => {
      const text = snapshot.files.get(problems.file);
      if (text !== undefined) return parse(text, problems);
      reportMissing(snapshot, problems);
      return undefined;
    });
  // An id in a board is never more than small letters, digits and single dashes, so the double dash
  // keeps the ids of any two boards apart.
  const svg = (theme: string) =>
    read(`${theme}.svg`, (text, problems) => readBoardSvg(text, problems, `${id}--${theme}--`));

  const parts = [
    read("board.yaml", (text, problems) => {
      const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
      const result = readYaml(source, boardDescriptionSchema, problems, { firstLine: 1, ownerLine: 1 });
      checkFileName(result, problems);
      return text;
    }),
    svg("light"),
    svg("dark"),
  ];
  const [description, light, dark] = parts.map(({ value }) => value);
  const complete = description !== undefined && light !== undefined && dark !== undefined;
  return {
    value: complete ? { id, description, light, dark } : undefined,
    problems: parts.flatMap(({ problems }) => problems),
    uses: [],
    defines: [],
    complete,
  };
}

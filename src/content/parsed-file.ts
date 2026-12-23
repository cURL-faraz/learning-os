import { contain, FileProblems, hasErrors, type Problem } from "./problems";
import type { YamlResult } from "./yaml";

export interface Mention {
  kind: "lesson" | "board" | "node" | "exercise" | "question";
  id: string;
  line: number;
}

export interface Definition extends Mention {
  /** The lesson a node points to. */
  lesson?: { id: string; line: number };
}

export interface ParsedFile<T> {
  /** Missing when the file has an error. */
  value: T | undefined;
  /** Every problem inside this file. */
  problems: Problem[];
  /** Ids this file uses from other files. */
  uses: Mention[];
  /** Ids this file defines that must be unique in the vault, or that others may use. */
  defines: Definition[];
  /** False when the file was too broken to list everything it defines. */
  complete: boolean;
}

export interface Draft {
  problems: FileProblems;
  uses: Mention[];
  defines: Definition[];
  complete: boolean;
}

const emptyDraft = (file: string): Draft => ({
  problems: new FileProblems(file),
  uses: [],
  defines: [],
  complete: true,
});

/** Runs a parser for one file. Nothing it does, or throws, affects another file. */
export function parseFile<T>(file: string, parse: (draft: Draft) => T | undefined): ParsedFile<T> {
  const draft = emptyDraft(file);
  const { problems } = draft;
  const finished = contain(problems, () => ({ value: parse(draft) }));
  problems.sort();
  return {
    value: hasErrors(problems.list) ? undefined : finished?.value,
    problems: problems.list,
    uses: draft.uses,
    defines: draft.defines,
    complete: finished !== undefined && draft.complete,
  };
}

/** The app finds a file by its name, so the id inside must be the same. */
export function checkFileName(result: YamlResult<unknown>, problems: FileProblems): void {
  const name = /^(?:Lessons\/([^/]+)\/lesson\.md|Roadmaps\/([^/]+)\.yaml|Boards\/([^/]+)\.board\.yaml)$/
    .exec(problems.file)
    ?.slice(1)
    .find(Boolean);
  const id = result.valueAt(["id"]);
  if (!name || typeof id !== "string" || id === name) return;
  problems.error(result.lineOf(["id"]), `The id "${id}" does not match the name "${name}".`, "Make the two the same.");
}

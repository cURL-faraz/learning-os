import { count } from "@/words";
export interface Problem {
  severity: "error" | "warning";
  /** Path inside the vault. */
  file: string;
  /** Counted from 1. */
  line: number;
  message: string;
  /** What to do about it. */
  fix: string;
}

export function hasErrors(problems: readonly Problem[]): boolean {
  return problems.some(({ severity }) => severity === "error");
}

/** More than anyone fixes in one go. A file with more errors is not read any further. */
export const MAX_PROBLEMS = 100;
const MAX_LENGTH = 300;

/** Thrown to stop reading a file that has too many errors; `contain` catches it. */
class TooManyErrors extends Error {}

/** The problems of one file: a bounded list, however broken the file is. */
export class FileProblems {
  readonly #counts = { error: 0, warning: 0 };

  constructor(
    readonly file: string,
    readonly list: Problem[] = [],
  ) {
    for (const { severity } of list) this.#counts[severity] += 1;
  }

  /** Does not return when the file has too many errors. */
  error(line: number, message: string, fix: string): void {
    if (!this.#add("error", line, message, fix)) throw new TooManyErrors();
  }

  warning(line: number, message: string, fix: string): void {
    this.#add("warning", line, message, fix);
  }

  /** False once more warnings would not be shown, so there is no need to look for them. */
  get takesWarnings(): boolean {
    return this.#counts.warning <= MAX_PROBLEMS;
  }

  sort(): void {
    this.list.sort((a, b) => a.line - b.line);
  }

  #add(severity: Problem["severity"], line: number, message: string, fix: string): boolean {
    const count = ++this.#counts[severity];
    if (count <= MAX_PROBLEMS) {
      this.list.push({ severity, file: this.file, line, message: shorten(message), fix: shorten(fix) });
      return true;
    }
    if (count === MAX_PROBLEMS + 1) {
      const last = this.list.reduce((highest, problem) => Math.max(highest, problem.line), line);
      const more = `This file has more ${severity}s; they are not shown.`;
      this.list.push({ severity, file: this.file, line: last, message: more, fix: "Fix these first, then check again." });
    }
    return false;
  }
}

function shorten(text: string): string {
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text;
}

/**
 * Runs `read` for one file. Whatever it throws becomes a problem of that file, so no file can take
 * the others down. Gives undefined when it did not finish.
 */
export function contain<T>(problems: FileProblems, read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (error instanceof TooManyErrors) return undefined;
    const name = error instanceof Error ? error.name : "unknown error";
    // Only the kind of error: a message can quote the file.
    console.error(`Reading ${problems.file} failed: ${name}`);
    problems.list.push({
      severity: "error",
      file: problems.file,
      line: 1,
      message: `The app could not read this file (${name}).`,
      fix: "Undo the last change to it, or make it simpler. If it looks right, this is a bug in the app.",
    });
    return undefined;
  }
}

/** The vault was read, but this file in it needs fixing. The message is safe to log: it quotes no content. */
export class ContentError extends Error {
  override name = "ContentError";
  // Private, because logging an error also prints its public fields.
  readonly #problems: readonly Problem[];

  constructor(problems: readonly Problem[]) {
    const files = [...new Set(problems.map(({ file }) => file))].join(", ");
    super(`${files} has ${count(problems.length, "problem")}.`);
    this.#problems = problems;
  }

  get problems(): readonly Problem[] {
    return this.#problems;
  }
}

/** The vault could not be read at all. The message is safe to log and to show: no token, no content. */
export class ContentSourceError extends Error {
  override name = "ContentSourceError";
}

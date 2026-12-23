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

/** The vault was read, but this file in it needs fixing. */
export class ContentError extends Error {
  override name = "ContentError";
  constructor(readonly problems: readonly Problem[]) {
    super(problems.map(({ file, line, message, fix }) => `${file}:${line} ${message} ${fix}`).join("\n"));
  }
}

/** The vault could not be read at all. The message is safe to log and to show: no token, no content. */
export class ContentSourceError extends Error {
  override name = "ContentSourceError";
}

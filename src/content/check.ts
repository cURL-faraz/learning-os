import { folderSource } from "./folder-source";
import type { Problem } from "./problems";
import { knownScenes, type SceneTypes } from "./schemas";
import { parseVault } from "./vault";

export interface VaultReport {
  problems: readonly Problem[];
  errors: number;
  warnings: number;
  /** For people: every problem with its place and fix, then the totals. */
  text: string;
}

/** Checks a whole vault in a folder. Throws `ContentSourceError` if the folder cannot be read. */
export async function checkVault(folder: string, scenes: SceneTypes = knownScenes): Promise<VaultReport> {
  const { problems, fileCount } = parseVault(await folderSource(folder).read(), scenes);
  const errors = problems.filter(({ severity }) => severity === "error").length;
  const warnings = problems.length - errors;
  const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;
  const details = problems.map(
    ({ file, line, severity, message, fix }) => `${file}:${line}  ${severity}\n  ${message}\n  Fix: ${fix}\n`,
  );
  const total = `${count(fileCount, "file")} checked: ${count(errors, "error")}, ${count(warnings, "warning")}.`;
  return { problems, errors, warnings, text: [...details, total].join("\n") };
}

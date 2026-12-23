import { ContentSourceError } from "./problems";

/** Every vault file the app uses, as it was at one moment. */
export interface Snapshot {
  /** The commit on GitHub, or a hash of the files in a folder. */
  version: string;
  /** Path inside the vault to text. */
  files: ReadonlyMap<string, string>;
}

/** Where vault files are read from. A failure is always a `ContentSourceError`, never fewer files. */
export interface ContentSource {
  /** Tells sources apart, for example in the stored snapshot. */
  name: string;
  /** Passing the last snapshot lets the source skip files that did not change. */
  read: (previous?: Snapshot) => Promise<Snapshot>;
}

export const vaultFolders = ["Roadmaps", "Lessons", "Boards"];
const MAX_FILE_BYTES = 5_000_000;

/** Only these paths are ever read, so nothing in a file can point outside the vault. */
export function isContentPath(path: string): boolean {
  return /^(Roadmaps\/[^/]+\.yaml|Lessons\/[^/]+\/lesson\.md|Boards\/[^/]+\.(board\.yaml|light\.svg|dark\.svg))$/.test(path);
}

export function decodeFile(bytes: Uint8Array, path: string): string {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new ContentSourceError(`${path} is larger than 5 MB.`);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new ContentSourceError(`${path} is not UTF-8 text.`);
  }
}

export function finishSnapshot(name: string, version: string, files: ReadonlyMap<string, string>): Snapshot {
  if (!files.size) {
    throw new ContentSourceError(`${name} has no roadmaps, lessons or boards. Is it the right vault?`);
  }
  return { version, files: new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))) };
}

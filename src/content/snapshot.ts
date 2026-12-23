import { ContentSourceError, MAX_PROBLEMS } from "./problems";

export const unreadableReasons = ["too large", "not text"] as const;

/** Every vault file the app uses, as it was at one moment. */
export interface Snapshot {
  /** The commit on GitHub, or a hash of the files in a folder. */
  version: string;
  /** Path inside the vault to text. */
  files: ReadonlyMap<string, string>;
  /** Content files that are there but could not be taken over, with the reason. */
  unreadable: ReadonlyMap<string, (typeof unreadableReasons)[number]>;
  /** Files that look like content but are not where, or named as, the app expects. Not every one, if there are many. */
  ignored: readonly string[];
}

/** Where vault files are read from. A failure is always a `ContentSourceError`, never fewer files. */
export interface ContentSource {
  /** Tells sources apart, for example in the stored snapshot. */
  name: string;
  /** Passing the last snapshot lets the source skip files that did not change. */
  read: (previous?: Snapshot) => Promise<Snapshot>;
}

export const vaultFolders = ["Roadmaps", "Lessons", "Boards"];

// Parsing takes time in proportion to size, on the server and while the learner waits. Text is
// written by hand and stays far below its limit; a generated board can reach 1 MB.
const MAX_TEXT_KB = 256;
const MAX_SVG_KB = 1536;
const MAX_VAULT_MB = 30;

export const maxKilobytes = (path: string) => (path.endsWith(".svg") ? MAX_SVG_KB : MAX_TEXT_KB);

/** Only these paths are ever read, so nothing in a file can point outside the vault. */
function isContentPath(path: string): boolean {
  return /^(Roadmaps\/[^/]+\.yaml|Lessons\/[^/]+\/lesson\.md|Boards\/[^/]+\.(board\.yaml|light\.svg|dark\.svg))$/.test(path);
}

/** Someone probably meant this file to be read: it is of the right kind, in or near the right folder. */
function looksLikeContent(path: string): boolean {
  const [folder = "", ...rest] = path.split("/");
  return (
    rest.length > 0 &&
    vaultFolders.some((name) => name.toLowerCase() === folder.toLowerCase()) &&
    !rest.some((part) => part.startsWith(".")) &&
    /\.(ya?ml|md|svg)$/i.test(path)
  );
}

/** Collects the files of one snapshot, with the same rules for every content source. */
export class SnapshotDraft {
  readonly #files = new Map<string, string>();
  readonly #unreadable = new Map<string, (typeof unreadableReasons)[number]>();
  readonly #ignored: string[] = [];
  #totalBytes = 0;

  /** `name` is the source, for messages. */
  constructor(readonly name: string) {}

  /** Decides from path and size whether a file is worth reading, and remembers why if not. */
  wants(path: string, bytes: number): boolean {
    if (!isContentPath(path)) {
      if (looksLikeContent(path)) this.#ignored.push(path);
      return false;
    }
    if (this.#isTooLarge(path, bytes)) return false;
    this.#totalBytes += bytes;
    if (this.#totalBytes > MAX_VAULT_MB * 1024 * 1024) {
      throw new ContentSourceError(
        `The ${this.name} has more than ${MAX_VAULT_MB} MB of lessons, boards and roadmaps. Make the largest boards smaller.`,
      );
    }
    return true;
  }

  add(path: string, content: Uint8Array | string): void {
    if (typeof content === "string") {
      this.#files.set(path, content);
      return;
    }
    // The size known beforehand can be missing or out of date.
    if (this.#isTooLarge(path, content.byteLength)) return;
    try {
      this.#files.set(path, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content));
    } catch {
      this.#unreadable.set(path, "not text");
    }
  }

  #isTooLarge(path: string, bytes: number): boolean {
    const tooLarge = bytes > maxKilobytes(path) * 1024;
    if (tooLarge) this.#unreadable.set(path, "too large");
    return tooLarge;
  }

  /** `version` is known, or made from everything collected. */
  finish(version: string | ((everything: string) => string)): Snapshot {
    if (!this.#files.size && !this.#unreadable.size) {
      throw new ContentSourceError(`The ${this.name} has no roadmaps, lessons or boards. Is it the right vault?`);
    }
    const byPath = <T>(entries: Map<string, T>) => [...entries].sort(([a], [b]) => (a < b ? -1 : 1));
    const files = byPath(this.#files);
    const unreadable = byPath(this.#unreadable);
    // One more than is shown, so that it is known when some are left out.
    const ignored = this.#ignored.sort().slice(0, MAX_PROBLEMS + 1);
    return {
      version: typeof version === "string" ? version : version(JSON.stringify([files, unreadable, ignored])),
      files: new Map(files),
      unreadable: new Map(unreadable),
      ignored,
    };
  }
}

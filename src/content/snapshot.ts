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
  /** What the learner wrote in `Notes/Mine/`, as path to text. It is not lesson content, and never keeps that from being read. */
  notes: ReadonlyMap<string, string>;
  /** Files in `Notes/Mine/` that are too large, not text, or too many. */
  unreadNotes: readonly string[];
}

/** Where vault files are read from. A failure is always a `ContentSourceError`, never fewer files. */
export interface ContentSource {
  /** Tells sources apart, for example in the stored snapshot. */
  name: string;
  /** Passing the last snapshot lets the source skip files that did not change. */
  read: (previous?: Snapshot) => Promise<Snapshot>;
}

export const vaultFolders = ["Roadmaps", "Lessons", "Boards"];
export const notesFolder = "Notes";

// Parsing takes time in proportion to size, on the server and while the learner waits. Text is
// written by hand and stays far below its limit; a generated board can reach 1 MB.
const MAX_TEXT_KB = 256;
const MAX_SVG_KB = 1536;
const MAX_VAULT_MB = 30;
const MAX_NOTES_MB = 5;
const MAX_NOTES = 1000;

export const maxKilobytes = (path: string) => (path.endsWith(".svg") ? MAX_SVG_KB : MAX_TEXT_KB);

/** Only these paths are ever read, so nothing in a file can point outside the vault. */
function isContentPath(path: string): boolean {
  return /^(Roadmaps\/[^/]+\.yaml|Lessons\/[^/]+\/lesson\.md|Boards\/[^/]+\.(board\.yaml|light\.svg|dark\.svg))$/.test(path);
}

/** Not in hidden folders, where Obsidian keeps its own files. */
const isOwnNote = (path: string) => /^Notes\/Mine\/(?!\.)([^/]+\/(?!\.))*[^/]+\.md$/i.test(path);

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
  readonly #notes = new Map<string, string>();
  readonly #unreadNotes = new Set<string>();
  #totalBytes = 0;
  #noteBytes = 0;
  #noteCount = 0;

  /** `name` is the source, for messages. */
  constructor(readonly name: string) {}

  /** Decides from path and size whether a file is worth reading, and remembers why if not. */
  wants(path: string, bytes: number): boolean {
    if (isOwnNote(path)) return this.#wantsNote(path, bytes);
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

  #wantsNote(path: string, bytes: number): boolean {
    const fits = bytes <= MAX_TEXT_KB * 1024 && this.#noteBytes + bytes <= MAX_NOTES_MB * 1024 * 1024 && this.#noteCount < MAX_NOTES;
    if (fits) {
      this.#noteBytes += bytes;
      this.#noteCount += 1;
    } else this.#unreadNotes.add(path);
    return fits;
  }

  #addNote(path: string, content: Uint8Array | string): void {
    try {
      this.#notes.set(path, typeof content === "string" ? content : new TextDecoder("utf-8", { fatal: true }).decode(content));
    } catch {
      this.#unreadNotes.add(path);
    }
  }

  add(path: string, content: Uint8Array | string): void {
    if (isOwnNote(path)) {
      this.#addNote(path, content);
      return;
    }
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
    const notes = byPath(this.#notes);
    const unreadNotes = [...this.#unreadNotes].sort();
    // One more than is shown, so that it is known when some are left out.
    const ignored = this.#ignored.sort().slice(0, MAX_PROBLEMS + 1);
    return {
      version: typeof version === "string" ? version : version(JSON.stringify([files, unreadable, ignored, notes, unreadNotes])),
      files: new Map(files),
      unreadable: new Map(unreadable),
      ignored,
      notes: new Map(notes),
      unreadNotes,
    };
  }
}

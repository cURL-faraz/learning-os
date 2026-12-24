import { ContentSourceError, getVaultNotes, readForeignMarkdown } from "@/content";
import { plain, type NoteText } from "./entries";

/** A file the learner wrote in Obsidian, in `Notes/Mine/`. The app only reads it. */
export interface OwnFile {
  /** Inside `Notes/Mine/`, with its folders. */
  path: string;
  title: string;
  /** Where it is, such as `Notes/Mine/Week 1`. */
  folder: string;
  /** Safe HTML. Links and Obsidian's own signs are shown as they were typed. */
  html: string;
}

const root = "Notes/Mine/";

function open(file: string, text: string): OwnFile {
  // Obsidian keeps a note's properties above its text.
  const body = text.replace(/\r\n?/g, "\n").replace(/^---\n(?:[^]*?\n)?---(?:\n|$)/, "");
  const slash = file.lastIndexOf("/");
  return { path: file.slice(root.length), title: file.slice(slash + 1).replace(/\.md$/i, ""), folder: file.slice(0, slash), html: readForeignMarkdown(body).html };
}

/** Null when the vault cannot be read now. */
async function readNotes() {
  try {
    return await getVaultNotes();
  } catch (error) {
    if (error instanceof ContentSourceError) return null;
    throw error;
  }
}

/** By name, and the names of those that could not be read. */
export async function getOwnFiles(): Promise<{ files: OwnFile[]; unread: readonly string[] }> {
  const { notes, unread } = (await readNotes()) ?? { notes: new Map<string, string>(), unread: [] };
  const files = [...notes].map(([file, text]) => open(file, text));
  return { files: files.sort((a, b) => a.title.localeCompare(b.title)), unread };
}

export async function getOwnFile(path: string): Promise<OwnFile | null> {
  const file = `${root}${path}`;
  const text = (await readNotes())?.notes.get(file);
  return text === undefined ? null : open(file, text);
}

export const textOfFile = ({ html }: OwnFile): NoteText => ({ id: "note", part: "Your note", text: plain(html) });

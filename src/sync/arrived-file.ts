import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from "yaml";

/** What became of a file that was taken in. For any other this is the reason. */
export const taken = "taken";

export type ArrivedFile = { ok: true; content: unknown } | { ok: false; reason: string };

/** What tells the files of one folder of the exchange from those of another. */
export interface Folder {
  /** With the slash. */
  path: string;
  nameShape: string;
  /** What a file is for, in its name and once more in `field`. Null when it is not named as it should be. */
  idOf: (path: string) => string | null;
  field: string;
  kilobytes: number;
  /** The latest matter most, so they come first. */
  isNewestFirst?: true;
}

const isDate = (text: string) => {
  const day = new Date(`${text}T00:00:00Z`);
  // The database has no year 0.
  return day.getUTCFullYear() > 0 && day.toISOString().startsWith(text);
};

export const answersFolder: Folder = {
  path: "questions/",
  nameShape: "questions/YYYY-MM-DD-<ref>.yaml",
  idOf: (path) => {
    const [, date = "", ref = ""] = /^questions\/(\d{4}-\d{2}-\d{2})-([a-z\d]{2,16})\.yaml$/.exec(path) ?? [];
    return ref && isDate(date) ? ref : null;
  },
  field: "ref",
  kilobytes: 16,
};
export const quizzesFolder: Folder = {
  path: "quizzes/",
  nameShape: "quizzes/YYYY-MM-DD.yaml",
  idOf: (path) => {
    const [, date = ""] = /^quizzes\/(\d{4}-\d{2}-\d{2})\.yaml$/.exec(path) ?? [];
    return date && isDate(date) ? date : null;
  },
  field: "date",
  kilobytes: 64,
  isNewestFirst: true,
};

/** Null when the size is fine. */
export const tooLarge = ({ kilobytes }: Folder, size: number) => (size > kilobytes * 1024 ? `It is larger than ${kilobytes} KB` : null);

/**
 * Reads the YAML of a file, with the rules of the exchange. What is in the fields is for the module that
 * takes it to check. A reason never repeats what is in the file.
 */
export function readArrivedFile(folder: Folder, id: string, bytes: Uint8Array): ArrivedFile {
  const refuse = (reason: string): ArrivedFile => ({ ok: false, reason });
  const size = tooLarge(folder, bytes.byteLength);
  if (size) return refuse(size);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return refuse("It is not text in UTF-8");
  }
  try {
    const document = parseDocument(text, { version: "1.2", schema: "core", strict: true, uniqueKeys: true, merge: false, prettyErrors: false, logLevel: "error" });
    if (document.errors.length || document.warnings.length || /^%/m.test(text.split(/^---/m)[0] ?? "")) return refuse("It is not valid YAML");
    const odd: unknown[] = [];
    visit(document, (_, node) => {
      if (!isNode(node)) return;
      const isOdd = isAlias(node) || Boolean(node.anchor) || Boolean(node.tag);
      if (isOdd || (isMap(node) && node.items.some(({ key }) => !isScalar(key) || typeof key.value !== "string"))) odd.push(node);
    });
    if (odd.length) return refuse("It uses anchors, aliases, tags or odd field names, which are not allowed");
    const content = document.toJS() as unknown;
    const { field } = folder;
    const named = typeof content === "object" && content !== null && Object.hasOwn(content, field) ? (content as Record<string, unknown>)[field] : undefined;
    return named === id ? { ok: true, content } : refuse(`Its ${field} is not the one in its name`);
  } catch {
    return refuse("It cannot be read, for example because it is nested too deeply");
  }
}

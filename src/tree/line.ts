/** What one line looks like by itself, before its neighbours are known. */
export type Line =
  | { kind: "blank" | "drawing" | "fence" }
  | (Entry & { kind: "heading"; level: number })
  /** `branch` was drawn (├──), `bullet` starts with a list mark, `text` has neither. */
  | (Entry & { kind: "branch" | "bullet" | "text"; column: number });

/** The words of a line, taken apart. `text` is all of it, as written. */
export interface Entry {
  text: string;
  /** Without number, checkbox, type labels and completion. Never empty. */
  title: string;
  /** As written, without the closing mark: 1.2.3 */
  number: string | null;
  /** [Lesson], without the brackets. */
  labels: string[];
  /** Percent. */
  completion: number | null;
  checked: boolean | null;
}

/** ASCII, Arabic and Persian digits. */
export const DIGIT = "0-9٠-٩۰-۹";
export const toAsciiDigits = (text: string) =>
  text.replace(/[٠-٩۰-۹]/g, (digit) => String((digit.codePointAt(0) ?? 0) & 0xf));

const TAB_WIDTH = 4;
const BAR = /[│┃║╎╏┆┇┊┋¦|]/;
// Invisible: marks for writing direction, zero-width space, byte order mark.
const MARK = /[\u200B\u200E\u200F\uFEFF]/;
const DRAWN_BRANCH = /[├┝┞┟┠┡┢┣╞╟╠└┕┖┗╘╙╚╰┌┍┎┏╒╓╔╭][-─━═╌╍┄┅┈┉╴╶╸╺]*(?:[┬┯┰┳╤╥╦][-─━═╌╍┄┅┈┉╴╶╸╺]*)?[>►▶╼]?/y;
const TYPED_BRANCH = /[|+`'\\](?:[-_─]{2,}|[-_─](?=\s))>?/y;
const BULLET = /[-*+•◦‣⁃▪▫●○–—·](?=\s)/y;
const ONLY_DRAWING = /^[\s\u2500-\u257F\u200B\u200E\u200F\uFEFF\-=_*~|+`#>¦]*$/;

export function readLine(raw: string): Line {
  if (ONLY_DRAWING.test(raw)) {
    const written = raw.trim();
    if (/^(?:```|~~~)/.test(written)) return { kind: "fence" };
    return { kind: written && !isInvisible(written) ? "drawing" : "blank" };
  }
  if (/^\s*(?:```|~~~)/.test(raw)) return { kind: "fence" };

  let at = 0;
  let column = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const found = pattern.exec(raw)?.[0];
    if (found) at += found.length;
    return found;
  };
  let kind: "branch" | "bullet" | "text" = "text";
  for (; at < raw.length; at += 1) {
    const char = raw.charAt(at);
    if (char === "\t") column += TAB_WIDTH - (column % TAB_WIDTH);
    else if (MARK.test(char)) continue;
    else if (/\s/.test(char)) column += 1;
    else if (take(TYPED_BRANCH)) {
      kind = "branch";
      break;
    } else if (BAR.test(char)) column += 1;
    else break;
  }
  if (kind === "text" && take(DRAWN_BRANCH)) kind = "branch";
  if (kind === "text") {
    const marks = take(/#{1,6}(?=\s)/y);
    if (marks) return { kind: "heading", level: marks.length, ...readEntry(withoutClosingMarks(raw.slice(at).trim())) };
    if (take(BULLET)) kind = "bullet";
  }
  return { kind, column, ...readEntry(raw.slice(at).trim()) };
}

const isInvisible = (text: string) => /^[\s\u200B\u200E\u200F\uFEFF]*$/.test(text);

/** `## Title ##` is a heading too. */
function withoutClosingMarks(text: string): string {
  let end = text.length;
  while (text[end - 1] === "#") end -= 1;
  return end > 0 && end < text.length && /\s/.test(text.charAt(end - 1)) ? text.slice(0, end).trim() : text;
}

const CHECKBOX = /^(?:\[([\sxX])\]|([☐☑]))\s+/;
// "3 ways to wait" is a title, so a single number needs a closing mark.
const NUMBER = new RegExp(`^([${DIGIT}]+(?:\\.[${DIGIT}]+)*)([.):-]?)\\s+`);
const PERCENT = new RegExp(`^(?:[%٪]\\s*([${DIGIT}]+(?:[.٫][${DIGIT}]+)?)|([${DIGIT}]+(?:[.٫][${DIGIT}]+)?)\\s*[%٪])$`);
const LABEL = /^\p{L}[\p{L}\p{M}\p{N}\s\u200C/&_-]{0,39}$/u;
const MAX_ENDINGS = 8;

function readEntry(text: string): Entry {
  const entry: Entry = { text, title: text, number: null, labels: [], completion: null, checked: null };
  let rest = text;

  const readCheckbox = () => {
    const box = CHECKBOX.exec(rest);
    if (!box || box[0].length === rest.length) return;
    entry.checked = box[2] ? box[2] === "☑" : box[1]?.toLowerCase() === "x";
    rest = rest.slice(box[0].length);
  };
  readCheckbox();
  const number = NUMBER.exec(rest);
  if (number?.[1] && number[0].length < rest.length && (number[2] || number[1].includes("."))) {
    entry.number = number[1];
    rest = rest.slice(number[0].length);
    if (entry.checked === null) readCheckbox();
  }
  if (rest.startsWith("[")) {
    const end = rest.indexOf("]");
    const label = rest.slice(1, end).trim();
    // [Queues](https://…) is a link.
    if (end !== -1 && /^\s+\S/.test(rest.slice(end + 1, end + 40)) && LABEL.test(label)) {
      entry.labels.push(label);
      rest = rest.slice(end + 1).trim();
    }
  }

  const endings: string[] = [];
  for (let count = 0; count < MAX_ENDINGS; count += 1) {
    const ending = readEnding(trimMarks(rest));
    if (!ending) break;
    const completion = percentOf(ending.inside);
    if (completion !== null && entry.completion === null) entry.completion = completion;
    else if (completion === null && ending.isLabel) endings.unshift(ending.inside);
    else break;
    rest = ending.before;
  }
  entry.labels.push(...endings);
  entry.title = rest;
  return entry;
}

/** The last piece of a title that may be a label or a completion: (50%), [50%], [Lesson], – 50% */
function readEnding(text: string): { before: string; inside: string; isLabel: boolean } | undefined {
  const close = text.at(-1);
  const isLabel = close === "]";
  let start: number;
  let inside: string;
  if (isLabel || close === ")") {
    start = text.lastIndexOf(isLabel ? "[" : "(");
    inside = text.slice(start + 1, -1).trim();
    if (start < 1 || (isLabel ? !LABEL.test(inside) && percentOf(inside) === null : percentOf(inside) === null)) return;
    // The brackets in a[i] belong to the title.
    if (isLabel && !/[\s\])\u200B\u200E\u200F]/.test(text.charAt(start - 1))) return;
  } else {
    // Without a separator the percentage is part of the sentence: "Cut the cost by 50%".
    const tail = text.slice(-20);
    const found = /(?:\s[-–—|:]|:)\s*([^\s–—|:-][^–—|:-]*)$|(?:\t|\s{2})\s*(\S+(?: [%٪])?)$/.exec(tail);
    inside = (found?.[1] ?? found?.[2] ?? "").trim();
    if (!found || percentOf(inside) === null) return;
    start = text.length - tail.length + found.index;
  }
  const before = trimMarks(text.slice(0, start));
  return before ? { before, inside, isLabel } : undefined;
}

function percentOf(text: string): number | null {
  if (text.length > 20) return null;
  const found = PERCENT.exec(text);
  const value = Number(toAsciiDigits(found?.[1] ?? found?.[2] ?? "").replace("٫", "."));
  return found && value <= 100 ? value : null;
}

/** Without spaces and invisible marks at the end. */
function trimMarks(text: string): string {
  let end = text.length;
  while (end > 0 && isInvisible(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

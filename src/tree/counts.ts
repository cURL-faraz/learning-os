import { DIGIT, toAsciiDigits } from "./line";

/** A count in the header, such as "43 Videos", next to what the file holds. */
export interface StatedCount {
  /** As written in the header. */
  type: string;
  line: number;
  stated: number;
  found: number;
  /** What was counted: entries with this label, all layers, or all layers and nodes. */
  counted: "label" | "layers" | "entries";
}

export interface Countable {
  labels: readonly string[];
}

const LAYER_WORDS = new Set(["layer", "chapter", "section", "module", "part", "unit", "فصل", "بخش"]);
const ENTRY_WORDS = new Set(["node", "topic", "item", "entry"]);
const LABEL_WORDS = new Set(["lesson", "video", "exercise", "quiz", "project", "article", "lab", "درس", "ویدیو", "تمرین"]);
const TIME_WORDS = new Set(["second", "minute", "min", "hour", "hr", "day", "week", "month", "year", "دقیقه", "ساعت", "روز", "هفته", "ماه"]);

const SEPARATOR = /[()[\]{}|;·•،؛/]|,(?!\d)|\s[-–—&+]\s|\sand\s/i;
const WORDS = "\\p{L}[\\p{L}\\p{M}\\u200C-]*(?: \\p{L}[\\p{L}\\p{M}\\u200C-]*)?";
const NUMBER = `[${DIGIT}]{1,9}(?:[,٬][${DIGIT}]{3})*`;
const NUMBER_FIRST = new RegExp(`^(?<number>${NUMBER})\\+? ?(?<word>${WORDS})$`, "u");
const WORD_FIRST = new RegExp(`^(?<word>${WORDS}) ?[:=] ?(?<number>${NUMBER})$`, "u");
const MAX_HEADER = 2000;

interface Count {
  type: string;
  stated: number;
}

/** The counts in one header line. `isTitle`: its first words are a name, which may hold a number too. */
export function readCounts(text: string, isTitle: boolean): Count[] {
  return segments(text).flatMap((segment, index) => {
    const count = readCount(segment);
    if (count && (index > 0 || !isTitle || isTypeWord(count.type))) return [count];
    const tail = readCount(segment.split(" ").slice(-2).join(" "));
    return tail && isTypeWord(tail.type) ? [tail] : [];
  });
}

/** Whether a line holds counts and no other words. */
export function isOnlyCounts(text: string): boolean {
  const parts = segments(text);
  return parts.length > 0 && parts.every((part) => {
    const count = readCount(part);
    return count !== undefined && isTypeWord(count.type);
  });
}

/** "My course (10 Lessons)" is called "My course". */
export function withoutCounts(title: string): string {
  if (!title.endsWith(")")) return title;
  const start = title.lastIndexOf("(");
  const inside = title.slice(start + 1, -1);
  return start > 0 && readCounts(inside, false).length > 0 ? title.slice(0, start).trim() : title;
}

export function compareCounts(
  headers: readonly { line: number; counts: readonly Count[] }[],
  layers: readonly Countable[],
  nodes: readonly Countable[],
): StatedCount[] {
  const byLabel = new Map<string, number>();
  for (const { labels } of [...layers, ...nodes]) {
    for (const key of new Set(labels.map(keyOf))) byLabel.set(key, (byLabel.get(key) ?? 0) + 1);
  }
  return headers.flatMap(({ line, counts }) =>
    counts.map(({ type, stated }): StatedCount => {
      const key = keyOf(type);
      const labelled = byLabel.get(key);
      if (labelled === undefined && LAYER_WORDS.has(key)) {
        return { type, line, stated, found: layers.length, counted: "layers" };
      }
      if (labelled === undefined && ENTRY_WORDS.has(key)) {
        return { type, line, stated, found: layers.length + nodes.length, counted: "entries" };
      }
      return { type, line, stated, found: labelled ?? 0, counted: "label" };
    }),
  );
}

const segments = (text: string) =>
  text
    .slice(0, MAX_HEADER)
    .split(SEPARATOR)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);

function readCount(text: string): Count | undefined {
  const groups = (NUMBER_FIRST.exec(text) ?? WORD_FIRST.exec(text))?.groups;
  const type = groups?.["word"] ?? "";
  if (!type || type.split(" ").some((word) => TIME_WORDS.has(keyOf(word)))) return undefined;
  return { type, stated: Number(toAsciiDigits(groups?.["number"] ?? "").replace(/[,٬]/g, "")) };
}

function isTypeWord(type: string): boolean {
  const key = keyOf(type.split(" ").at(-1) ?? "");
  return LAYER_WORDS.has(key) || ENTRY_WORDS.has(key) || LABEL_WORDS.has(key);
}

/** "Quizzes", "quiz" and "Quiz" are one type. */
export function keyOf(type: string): string {
  const word = type.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("zzes")) return word.slice(0, -3);
  if (/(?:ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  return /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

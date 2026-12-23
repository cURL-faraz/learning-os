import { toAsciiDigits, type Entry, type Row } from "./line";
import { isIntroduction, isSentence } from "./names";

type Content = Row["content"];

export const isListed = (content: Content) =>
  content.kind === "bullet" || (content.kind === "text" && content.number !== null);
/** Nothing but words: no list mark, number, label, checkbox or completion. */
export const isPlain = (content: Content) =>
  isUnnumbered(content) && content.completion === null && !content.labels.length;
const isUnnumbered = (content: Content) => content.kind === "text" && content.number === null && content.checked === null;
const isBold = ({ kind, text, title }: Content) => kind === "text" && text.startsWith("**") && !title.startsWith("**");
const isFirst = ({ kind, number }: Content) => kind === "text" && number !== null && Number(toAsciiDigits(number)) === 1;
const columnOf = (content: Content) => (content.kind === "heading" ? 0 : content.column);

/** The row right below, with at most one blank line between. */
function rowBelow(rows: readonly Row[], index: number, texts: readonly string[]): Content | undefined {
  const line = rows[index]?.line ?? 0;
  const next = rows[index + 1];
  const isClose = next && (next.line === line + 1 || (next.line === line + 2 && !texts[line]?.trim()));
  return isClose ? next.content : undefined;
}

/** In Markdown with headings: the bold lines, and the plain ones that name the list right below them. The rest is prose. */
export function namedLists(rows: readonly Row[], texts: readonly string[]): Set<Row> {
  return new Set(
    rows.filter(({ line, content }, index) => {
      if (!isUnnumbered(content) || columnOf(content) !== 0) return false;
      if (!isPlain(content)) return true;
      if (isSentence(content.title)) return false;
      if (isBold(content)) return true;
      const below = rowBelow(rows, index, texts);
      if (!below || !isListed(below) || isIntroduction(content.title)) return false;
      // The second line of a paragraph is no name, and "2." goes on with the list above.
      const before = rows[index - 1];
      const isInParagraph = before?.line === line - 1 && isPlain(before.content);
      return !isInParagraph && (below.kind === "bullet" || isFirst(below));
    }),
  );
}

/** In text without headings: the lines without a number that stand above lists numbered from 1 again. */
export function namedNumbers(rows: readonly Row[], texts: readonly string[]): Set<Row> {
  const starts = new Map<number, number[]>();
  rows.forEach(({ content }, index) => {
    const below = rowBelow(rows, index, texts);
    const column = columnOf(content);
    if (!isUnnumbered(content) || !below || !isFirst(below) || columnOf(below) !== column) return;
    const same = starts.get(column) ?? [];
    same.push(index);
    starts.set(column, same);
  });
  const named = new Set<Row>();
  /** By column: whether the next number below goes on with a list that has begun. */
  const goesOn = new Map<number, boolean>();
  for (const row of [...rows].reverse()) {
    const column = columnOf(row.content);
    const found = starts.get(column) ?? [];
    // One list below the first line of the file is the file's list, and that line its title.
    if (!found.some((index) => index > 0)) continue;
    if (row.content.kind === "text" && row.content.number !== null) goesOn.set(column, !isFirst(row.content));
    else if (isUnnumbered(row.content) && !goesOn.get(column)) named.add(row);
  }
  return named;
}

/** How far out each row stands: a smaller number holds the larger ones below it. */
export function levelsOf(rows: readonly Row[], named: ReadonlySet<Row>, unclear: ReadonlySet<number>): (row: Row) => number {
  const byPlace = (row: Row) => {
    const { content, line } = row;
    if (content.kind === "heading") return content.level - 10;
    const place = content.column * 2;
    if (named.has(row)) return place - 0.5;
    if (isBold(content) && content.number !== null) return place - 0.25;
    // "Basics" holds "- Queues" right below it.
    return content.kind === "text" && !unclear.has(line) ? place : place + 1;
  };
  const byNumber = levelsByNumber(rows.filter((row) => !named.has(row)), byPlace);
  return (row) => (byNumber && !named.has(row) ? byNumber(row) : byPlace(row));
}

/** When all lines start at the same place, numbers such as 1.2 are the only sign of levels. */
function levelsByNumber(rows: readonly Row[], byPlace: (row: Row) => number): ((row: Row) => number) | undefined {
  const levelOf = ({ number }: Entry) =>
    number === null ? 0 : toAsciiDigits(number).replace(/(?:\.0+)+$/, "").split(".").length;
  const places = new Set(rows.map(byPlace));
  const levels = new Set(rows.flatMap(({ content }) => levelOf(content) || []));
  if (places.size > 1 || levels.size < 2) return undefined;
  // An entry without a number belongs to the numbered one before it.
  let hasNumber = false;
  return ({ content }) => {
    const level = levelOf(content);
    hasNumber ||= level > 0;
    return level || (hasNumber ? Infinity : 0);
  };
}

import { isSentence } from "./names";
import { readEntry, type Row } from "./line";

/** A line whose place is unclear. It is kept, and the learner is asked to look at it. */
export interface TreeWarning {
  line: number;
  message: string;
}

const UNCLEAR = "no branch in front, so kept as an entry; it may continue or explain the line above";

/** A shorter title had room for more words, so what stands below it is more likely a note. */
const MIN_WRAPPED = 24;
/** Windows lists the files of a folder this much further in than the folder's name, without a branch. */
const FILE_INDENT = 4;

/**
 * Lines of a drawn tree that have no branch. One that goes on where the text above it started is the
 * rest of a long title and is joined to it. `unclear` holds the ones that could be something else.
 */
export function joinWrapped(rows: readonly Row[]): { rows: Row[]; joined: Map<number, number>; warnings: TreeWarning[] } {
  const result: Row[] = [];
  const joined = new Map<number, number>();
  const warnings: TreeWarning[] = [];
  /** The last entry with a branch, and the lines that make up its title. */
  let above: { row: Row; column: number; textColumn: number; parts: Row[] } | undefined;
  const finish = () => {
    if (!above || above.parts.length < 2) return;
    const text = above.parts.map(({ content }) => content.text).join(" ");
    above.row.content = { ...above.row.content, ...readEntry(text) };
  };

  for (const { line, content } of rows) {
    const row = { line, content };
    if (above && content.kind === "text" && content.column > above.column) {
      if (continues(above, row)) {
        above.parts.push(row);
        joined.set(line, above.row.line);
        continue;
      }
      if (content.column !== above.textColumn + FILE_INDENT) warnings.push({ line, message: UNCLEAR });
    }
    if (content.kind === "branch") {
      finish();
      above = { row, column: content.column, textColumn: content.textColumn, parts: [{ line, content }] };
    }
    result.push(row);
  }
  finish();
  return { rows: result, joined, warnings };
}

function continues({ textColumn, parts }: { textColumn: number; parts: Row[] }, { line, content }: Row): boolean {
  const [first] = parts;
  const last = parts.at(-1);
  if (!first || last?.line !== line - 1 || content.kind !== "text") return false;
  if (content.number !== null || content.checked !== null) return false;
  // Labels and completion stand at the end of a title.
  const hasEnded = last.content.labels.length > 0 || last.content.completion !== null || isSentence(last.content.text);
  if (hasEnded || first.content.text.length < MIN_WRAPPED) return false;
  // Below "1. Soil" the text goes on under the number or under the word.
  const { text, number } = first.content;
  const afterNumber = number === null ? 0 : (/^\S+\s+/.exec(text)?.[0].length ?? 0);
  return content.column === textColumn || content.column === textColumn + afterNumber;
}

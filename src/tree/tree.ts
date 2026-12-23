import { compareCounts, isOnlyCounts, readCounts, withoutCounts, type StatedCount } from "./counts";
import { assignIds, slugify, type Named } from "./ids";
import { readLines, TREE_LIMITS, TreeError } from "./input";
import { readLine, toAsciiDigits, type Entry, type Line } from "./line";
import { nodesOf, type Outline, type OutlineLayer, type OutlineNode } from "./outline";

export type SkipReason =
  | "blank"
  | "only drawing"
  | "code fence"
  | "front matter"
  | "neither a heading nor a list entry"
  | "outside the drawn tree";

/** What became of one line. Every line of the file has exactly one of these. */
export type TreeLine = { line: number; text: string } & (
  | { as: "header" | "layer" | "node" }
  | { as: "skipped"; reason: SkipReason }
);

export interface Tree {
  outline: Outline;
  lines: TreeLine[];
  counts: StatedCount[];
}

interface Draft {
  entry: Entry;
  line: number;
  /** Nothing but words: no list mark, number, label, checkbox or completion. */
  isPlain: boolean;
  isHeading: boolean;
  children: Draft[];
}

type EntryLine = Extract<Line, Entry>;
interface Row {
  line: number;
  content: EntryLine;
}

/**
 * Reads an outline file: a drawn tree, indented text or Markdown. `name` is used as the title when
 * the file has none. Throws `TreeError` for a file that cannot be read as a whole.
 */
export function parseTree(input: string | Uint8Array, { name = "Roadmap" }: { name?: string } = {}): Tree {
  const texts = readLines(input);
  const skipped = new Map<number, SkipReason>();
  const rows = readRows(texts, skipped);

  const isDrawn = rows.some(({ content }) => content.kind === "branch");
  // Prose between headings and lists explains; without lists, plain lines are the entries.
  const hasProse =
    !isDrawn && rows.some(({ content }) => content.kind === "heading") && rows.some(({ content }) => isListed(content));
  const isProse = ({ content }: Row) => hasProse && isPlain(content);
  const prose = rows.filter(isProse);
  const entries = rows.filter((row) => !isProse(row));

  const { header, title, roots } = splitHeader(nest(entries), texts, isDrawn, skipped);
  // Prose counts as header up to the first entry below the title.
  const first = Math.min(...roots.map(({ line }) => line));
  const opening = entries[0]?.line ?? Infinity;
  for (const { line } of prose) {
    if (line < (title && header.has(title.line) ? first : opening)) header.add(line);
    else skipped.set(line, "neither a heading nor a list entry");
  }
  if (!roots.length) {
    throw new TreeError("empty", "No layers or nodes found. The file needs an outline: indented lines, a list, or a drawn tree.");
  }

  const headerLines = [...header].sort((a, b) => a - b);
  const titleLine = title?.line ?? headerLines[0];
  const byLine = new Map(rows.map(({ line, content }) => [line, content]));
  const titleEntry = title?.entry ?? byLine.get(titleLine ?? 0);
  const written = withoutCounts(titleEntry?.title ?? "");
  const outlineTitle = /[\p{L}\p{N}]/u.test(written) && !isOnlyCounts(written) ? written : name.trim() || "Roadmap";
  const outline: Outline = {
    id: slugify(outlineTitle, "roadmap"),
    title: outlineTitle,
    completion: titleEntry?.completion ?? null,
    layers: toLayers(roots, outlineTitle),
  };

  const layerLines = new Set(outline.layers.map(({ line }) => line));
  const lines = texts.map((text, index): TreeLine => {
    const line = index + 1;
    const reason = skipped.get(line);
    if (reason) return { line, text, as: "skipped", reason };
    return { line, text, as: header.has(line) ? "header" : layerLines.has(line) ? "layer" : "node" };
  });
  const counts = compareCounts(
    headerLines.map((line) => ({ line, counts: readCounts(byLine.get(line)?.text ?? "", line === titleLine) })),
    outline.layers,
    outline.layers.flatMap((layer) => Array.from(nodesOf(layer), ({ node }) => node)),
  );
  return { outline, lines, counts };
}

const isListed = (content: EntryLine) => content.kind === "bullet" || (content.kind === "text" && content.number !== null);
const isPlain = (content: EntryLine) =>
  content.kind === "text" &&
  content.number === null &&
  content.checked === null &&
  content.completion === null &&
  !content.labels.length;

/** The lines with words on them. The others are put in `skipped`. */
function readRows(texts: readonly string[], skipped: Map<number, SkipReason>): Row[] {
  const rows: Row[] = [];
  const start = skipFrontMatter(texts, skipped);
  texts.slice(start).forEach((text, index) => {
    const line = start + index + 1;
    const content = readLine(text);
    if ("text" in content) rows.push({ line, content });
    else if (content.kind === "blank") skipped.set(line, "blank");
    else if (content.kind === "fence") skipped.set(line, "code fence");
    else {
      skipped.set(line, "only drawing");
      // A title underlined with === or --- is a Markdown heading.
      const previous = rows.at(-1);
      const underline = /^(?:(=)=+|--+)\s*$/.exec(text);
      if (underline && previous?.line === line - 1 && previous.content.kind === "text" && previous.content.column === 0) {
        previous.content = { ...previous.content, kind: "heading", level: underline[1] ? 1 : 2 };
      }
    }
  });
  return rows;
}

/** Obsidian's block of fields at the top of a note. Returns where the rest starts. */
function skipFrontMatter(texts: readonly string[], skipped: Map<number, SkipReason>): number {
  if (texts[0]?.trimEnd() !== "---") return 0;
  const end = texts.findIndex((text, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(text));
  const fields = texts.slice(1, Math.max(end, 1));
  if (!fields.length || !/^[\w-]+:/.test(fields[0] ?? "")) return 0;
  if (!fields.every((text) => /^(?:[\w-]+:|\s|- |#|$)/.test(text))) return 0;
  for (let line = 1; line <= end + 1; line += 1) skipped.set(line, "front matter");
  return end + 1;
}

/** Puts every entry under the closest one before it that stands further out. */
function nest(rows: readonly Row[]): Draft[] {
  const rankOf = rankByNumber(rows) ?? rankByPlace;
  const roots: Draft[] = [];
  const open: { rank: number; draft: Draft }[] = [];
  for (const { line, content } of rows) {
    const { text, title, number, labels, completion, checked } = content;
    const draft: Draft = {
      entry: { text, title, number, labels, completion, checked },
      line,
      isPlain: isPlain(content),
      isHeading: content.kind === "heading",
      children: [],
    };
    const rank = rankOf(content);
    while ((open.at(-1)?.rank ?? -Infinity) >= rank) open.pop();
    (open.at(-1)?.draft.children ?? roots).push(draft);
    open.push({ rank, draft });
    if (open.length > TREE_LIMITS.levels) {
      throw new TreeError("too-deep", `Line ${line} is more than ${TREE_LIMITS.levels} levels deep. Check the indentation there.`);
    }
  }
  return roots;
}

/** Headings stand above everything else, and "Basics" above "- Queues" right below it. */
function rankByPlace(content: EntryLine): number {
  if (content.kind === "heading") return content.level - 10;
  return content.column * 2 + (content.kind === "text" ? 0 : 1);
}

/** When all lines start at the same place, numbers such as 1.2 are the only sign of levels. */
function rankByNumber(rows: readonly Row[]): ((content: EntryLine) => number) | undefined {
  const levelOf = ({ number }: Entry) =>
    number === null ? 0 : toAsciiDigits(number).replace(/(?:\.0+)+$/, "").split(".").length;
  const places = new Set(rows.map(({ content }) => rankByPlace(content)));
  const levels = new Set(rows.flatMap(({ content }) => levelOf(content) || []));
  if (places.size > 1 || levels.size < 2) return undefined;
  // An entry without a number belongs to the numbered one before it.
  let hasNumber = false;
  return (content) => {
    const level = levelOf(content);
    hasNumber ||= level > 0;
    return level || (hasNumber ? Infinity : 0);
  };
}

/** Finds the lines that name or describe the whole file, and the title if one entry holds all others. */
function splitHeader(
  all: Draft[],
  texts: readonly string[],
  isDrawn: boolean,
  skipped: Map<number, SkipReason>,
): { header: Set<number>; title: Draft | undefined; roots: Draft[] } {
  const header = new Set<number>();
  const isLoose = (draft: Draft) => draft.isPlain && !draft.isHeading && !draft.children.length;
  let roots = all;

  if (isDrawn) {
    // Loose lines around the drawing: a title above it, or "3 directories" below it.
    const start = roots.findIndex((draft) => !isLoose(draft));
    roots = roots.filter((draft, index) => {
      if (!isLoose(draft)) return true;
      if (index < start) header.add(draft.line);
      else skipped.set(draft.line, "outside the drawn tree");
      return false;
    });
  } else {
    const [first, second] = roots;
    if (first && second && isLoose(first) && isFileTitle(first, roots, texts)) header.add(first.line);
    roots = withoutCountLines(roots.slice(header.size), header);
  }

  const [only] = roots;
  const holdsAll = roots.length === 1 && only?.children.length && only.entry.number === null && !only.entry.labels.length;
  // Below a title that was found already, "Basics" with its nodes is a layer.
  if (!holdsAll || (header.size > 0 && !only.children.some(({ children }) => children.length))) {
    return { header, title: undefined, roots };
  }
  header.add(only.line);
  return { header, title: only, roots: withoutCountLines(only.children, header) };

  function withoutCountLines(drafts: Draft[], into: Set<number>): Draft[] {
    let start = 0;
    for (const draft of drafts) {
      if (!isLoose(draft) || !isOnlyCounts(draft.entry.text)) break;
      into.add(draft.line);
      start += 1;
    }
    return drafts.slice(start);
  }
}

/** Whether the first line of indented text is a title and not the first entry. */
function isFileTitle(first: Draft, roots: readonly Draft[], texts: readonly string[]): boolean {
  if (readCounts(first.entry.text, true).length > 0) return true;
  const others = roots.slice(1);
  if (others.every(({ isPlain: plain, isHeading }) => !plain || isHeading)) return true;
  const second = others[0];
  if (second && isOnlyCounts(second.entry.text)) return true;
  // A gap sets it apart, unless every entry is followed by one.
  const hasGapAfter = (line: number | undefined) => line !== undefined && line < texts.length && !texts[line]?.trim();
  return hasGapAfter(first.line) && !hasGapAfter(second?.line);
}

function toLayers(roots: readonly Draft[], title: string): OutlineLayer[] {
  // With one level there are only nodes, and they need a layer to stand in.
  const isFlat = roots.every(({ children }) => !children.length);
  const layerNames: Named[] = isFlat
    ? [{ title, parent: undefined }]
    : roots.map(({ entry }) => ({ title: entry.title, parent: undefined }));
  const layerIds = assignIds(layerNames, "layer");

  const names: Named[] = [];
  const nodes: OutlineNode[] = [];
  const toNodes = (drafts: readonly Draft[], parent: Named | undefined): OutlineNode[] =>
    drafts.map(({ entry, line, children }) => {
      const name = { title: entry.title, parent };
      const node: OutlineNode = { id: "", line, ...entry, nodes: [] };
      names.push(name);
      nodes.push(node);
      node.nodes = toNodes(children, name);
      return node;
    });
  const none = { number: null, labels: [], completion: null, checked: null };
  const layers = isFlat
    ? [{ id: layerIds[0] ?? "layer", line: null, text: title, title, ...none, nodes: toNodes(roots, layerNames[0]) }]
    : roots.map(({ entry, line, children }, index) => ({
        id: layerIds[index] ?? "layer",
        line,
        ...entry,
        nodes: toNodes(children, layerNames[index]),
      }));
  const ids = assignIds(names, "node");
  nodes.forEach((node, index) => {
    node.id = ids[index] ?? node.id;
  });
  return layers;
}

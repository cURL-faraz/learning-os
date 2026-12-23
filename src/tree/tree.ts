import { compareCounts, isOnlyCounts, readCounts, withoutCounts, type StatedCount } from "./counts";
import { assignIds, slugify, type Named } from "./ids";
import { readLines, TREE_LIMITS, TreeError } from "./input";
import { isPlain, isListed, levelsOf, namedLists, namedNumbers } from "./levels";
import { readLine, withoutInvisible, type Entry, type Row } from "./line";
import { isIntroduction } from "./names";
import { nodesOf, type Outline, type OutlineLayer, type OutlineNode } from "./outline";
import { joinWrapped, type TreeWarning } from "./wrapped";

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
  /** The rest of the title that starts on line `to`. */
  | { as: "joined"; to: number }
  | { as: "skipped"; reason: SkipReason }
);

export interface Tree {
  outline: Outline;
  lines: TreeLine[];
  counts: StatedCount[];
  warnings: TreeWarning[];
}

interface Draft {
  entry: Entry;
  line: number;
  isPlain: boolean;
  isHeading: boolean;
  children: Draft[];
}

/**
 * Reads an outline file: a drawn tree, indented text or Markdown. `name` is used as the title when
 * the file has none. Throws `TreeError` for a file that cannot be read as a whole.
 */
export function parseTree(input: string | Uint8Array, { name = "Roadmap" }: { name?: string } = {}): Tree {
  const written = readLines(input);
  const texts = written.map(withoutInvisible);
  const skipped = new Map<number, SkipReason>();
  const rows = readRows(texts, skipped);

  const isDrawn = rows.some(({ content }) => content.kind === "branch");
  const { rows: whole, joined, warnings } = isDrawn ? joinWrapped(rows) : { rows, joined: new Map<number, number>(), warnings: [] };
  // Prose between headings and lists explains; without lists, plain lines are the entries.
  const hasProse =
    !isDrawn && rows.some(({ content }) => content.kind === "heading") && rows.some(({ content }) => isListed(content));
  const named = isDrawn ? new Set<Row>() : hasProse ? namedLists(rows, texts) : namedNumbers(rows, texts);
  const isProse = (row: Row) => hasProse && isPlain(row.content) && !named.has(row);
  const prose = whole.filter(isProse);
  // "3 Lessons" between the title and the branches holds nothing.
  const firstBranch = whole.findIndex(({ content }) => content.kind === "branch");
  const countLines = whole.filter(({ content }, index) => index < firstBranch && isPlain(content) && isOnlyCounts(content.text));
  const left = new Set([...prose, ...countLines]);
  const entries = whole.filter((row) => !left.has(row));

  const levelOf = levelsOf(entries, named, new Set(warnings.map(({ line }) => line)));
  const { header, title, roots } = splitHeader(nest(entries, levelOf), texts, isDrawn, skipped);
  for (const { line } of countLines) header.add(line);
  // Prose counts as header up to the first entry below the title.
  const first = roots[0]?.line ?? Infinity;
  const opening = entries[0]?.line ?? Infinity;
  for (const { line } of prose) {
    if (line < (title && header.has(title.line) ? first : opening)) header.add(line);
    else skipped.set(line, "neither a heading nor a list entry");
  }
  if (!roots.length) {
    throw new TreeError("empty", "No layers or nodes found. The file needs an outline: indented lines, a list, or a drawn tree.");
  }

  const headerLines = [...header].sort((a, b) => a - b);
  const byLine = new Map(whole.map(({ line, content }) => [line, content]));
  const titleLine = title?.line ?? headerLines.find((line) => canBeTitle(byLine.get(line)));
  const titleEntry = title?.entry ?? byLine.get(titleLine ?? 0);
  const fromFile = titleLine !== undefined && canBeTitle(titleEntry) ? titleEntry : undefined;
  const outlineTitle = fromFile ? withoutCounts(fromFile.title) : name.trim() || "Roadmap";
  const outline: Outline = {
    id: slugify(outlineTitle, "roadmap"),
    title: outlineTitle,
    line: fromFile ? (titleLine ?? null) : null,
    text: fromFile?.text ?? outlineTitle,
    completion: titleEntry?.completion ?? null,
    layers: toLayers(roots, outlineTitle),
  };

  const layerLines = new Set(outline.layers.map(({ line }) => line));
  const lines = written.map((text, index): TreeLine => {
    const line = index + 1;
    const reason = skipped.get(line);
    if (reason) return { line, text, as: "skipped", reason };
    const to = joined.get(line);
    if (to !== undefined) return { line, text, as: "joined", to };
    return { line, text, as: header.has(line) ? "header" : layerLines.has(line) ? "layer" : "node" };
  });
  const counts = compareCounts(
    headerLines.map((line) => ({ line, counts: readCounts(byLine.get(line)?.text ?? "", line === titleLine) })),
    outline.layers,
    outline.layers.flatMap((layer) => Array.from(nodesOf(layer), ({ node }) => node)),
  );
  return { outline, lines, counts, warnings };
}

/** Whether a line has a name in it, and not only counts or "Here is the plan:". */
function canBeTitle(entry: Entry | undefined): boolean {
  const title = withoutCounts(entry?.title ?? "");
  return /[\p{L}\p{N}]/u.test(title) && !isOnlyCounts(title) && !isIntroduction(title);
}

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
  if (!fields.every((text) => text.trim() && /^(?:[\w-]+:|\s|- |#)/.test(text))) return 0;
  for (let line = 1; line <= end + 1; line += 1) skipped.set(line, "front matter");
  return end + 1;
}

/** Puts every entry under the closest one before it that stands further out. */
function nest(rows: readonly Row[], levelOf: (row: Row) => number): Draft[] {
  const roots: Draft[] = [];
  const open: { level: number; draft: Draft }[] = [];
  for (const row of rows) {
    const { line, content } = row;
    const { text, title, number, labels, completion, checked } = content;
    const draft: Draft = {
      entry: { text, title, number, labels, completion, checked },
      line,
      isPlain: isPlain(content),
      isHeading: content.kind === "heading",
      children: [],
    };
    const level = levelOf(row);
    while ((open.at(-1)?.level ?? -Infinity) >= level) open.pop();
    (open.at(-1)?.draft.children ?? roots).push(draft);
    open.push({ level, draft });
    if (open.length > TREE_LIMITS.levels) {
      throw new TreeError("too-deep", `Line ${line} is more than ${TREE_LIMITS.levels} levels deep. Check the indentation there.`);
    }
  }
  return roots;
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
  let hasName = false;

  if (isDrawn) {
    // Loose lines around the drawing: a title above it, or "3 directories" below it.
    const start = roots.findIndex((draft) => !isLoose(draft));
    // What stands outside the code fence is the text around the tree.
    const fence = texts.slice(0, roots[start]?.line ?? 0).findLastIndex((text) => readLine(text).kind === "fence") + 1;
    hasName = roots.slice(0, Math.max(start, 0)).some(({ line, entry }) => line > fence && canBeTitle(entry));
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
  if (!isDrawn) hasName = header.size > 0 && !only?.children.some(({ children }) => children.length);
  if (!holdsAll || hasName) {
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

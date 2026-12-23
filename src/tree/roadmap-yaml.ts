import { TreeError } from "./input";
import { nodesOf, type Outline, type OutlineLayer, type OutlineNode } from "./outline";

/**
 * The outline as a roadmap file for the vault. A roadmap has two levels, so deeper nodes follow the
 * one they hang from; comments keep that place, the line in the tree and the original wording.
 * Throws `TreeError` as soon as the file grows larger than `maxKilobytes`.
 */
export function roadmapYaml(outline: Outline, { maxKilobytes = Infinity }: { maxKilobytes?: number } = {}): string {
  // JSON text is valid YAML, whatever characters it holds.
  const text = (value: string) => JSON.stringify(value);
  const lines: string[] = [];
  let bytes = 0;
  const add = (...added: string[]) => {
    for (const line of added) bytes += encoder.encode(line).length + 1;
    if (bytes > maxKilobytes * 1024) {
      throw new TreeError("too-large", `The roadmap would be larger than the ${maxKilobytes} KB a vault file may have. Split the tree.`);
    }
    lines.push(...added);
  };
  add(
    "# Made from a tree. The tree does not state depth, minutes or difficulty, so these are placeholders:",
    "# job-ready (nothing is left out), 25 minutes and difficulty 1.",
    `id: ${text(outline.id)}`,
    ...origin(outline, []),
    `title: ${text(outline.title)}`,
    "layers:",
  );
  for (const layer of outline.layers) {
    const nodes = [...nodesOf(layer)];
    add(...origin(layer, []).map((line) => `  ${line}`));
    add(`  - id: ${text(layer.id)}`, `    title: ${text(layer.title)}`, nodes.length ? "    nodes:" : "    nodes: []");
    for (const { node, under } of nodes) {
      add(...origin(node, under).map((line) => `      ${line}`));
      add(`      - id: ${text(node.id)}`, `        title: ${text(node.title)}`);
      add("        depth: job-ready", "        minutes: 25", "        difficulty: 1");
    }
  }
  return `${lines.join("\n")}\n`;
}

const encoder = new TextEncoder();
const MAX_PARENT_TITLE = 40;

function shorten(title: string): string {
  const start = Array.from(title.slice(0, 2 * MAX_PARENT_TITLE + 2));
  return start.length > MAX_PARENT_TITLE ? `${start.slice(0, MAX_PARENT_TITLE - 1).join("")}…` : title;
}

function origin(entry: OutlineNode | OutlineLayer | Outline, under: readonly string[]): string[] {
  if (entry.line === null) return [];
  const place = under.length ? `, under ${under.map(shorten).join(" > ")}` : "";
  return [`# line ${entry.line}${place}${entry.text === entry.title ? "" : `: ${entry.text}`}`];
}

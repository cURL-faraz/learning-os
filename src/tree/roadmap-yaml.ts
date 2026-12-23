import { nodesOf, type Outline, type OutlineLayer, type OutlineNode } from "./outline";

/**
 * The outline as a roadmap file for the vault. A roadmap has two levels, so deeper nodes follow the
 * one they hang from; comments keep that place, the line in the tree and the original wording.
 */
export function roadmapYaml(outline: Outline): string {
  // JSON text is valid YAML, whatever characters it holds.
  const text = (value: string) => JSON.stringify(value);
  const lines = [
    "# Made from a tree. The tree does not state depth, minutes or difficulty, so these are placeholders:",
    "# job-ready (nothing is left out), 25 minutes and difficulty 1.",
    `id: ${text(outline.id)}`,
    `title: ${text(outline.title)}`,
    "layers:",
  ];
  for (const layer of outline.layers) {
    const nodes = [...nodesOf(layer)];
    lines.push(...origin(layer, []).map((line) => `  ${line}`));
    lines.push(`  - id: ${text(layer.id)}`, `    title: ${text(layer.title)}`, nodes.length ? "    nodes:" : "    nodes: []");
    for (const { node, under } of nodes) {
      lines.push(...origin(node, under).map((line) => `      ${line}`));
      lines.push(`      - id: ${text(node.id)}`, `        title: ${text(node.title)}`);
      lines.push("        depth: job-ready", "        minutes: 25", "        difficulty: 1");
    }
  }
  return `${lines.join("\n")}\n`;
}

function origin(entry: OutlineNode | OutlineLayer, under: readonly string[]): string[] {
  if (entry.line === null) return [];
  const place = under.length ? `, under ${under.join(" > ")}` : "";
  return [`# line ${entry.line}${place}${entry.text === entry.title ? "" : `: ${entry.text}`}`];
}

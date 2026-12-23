import type { StatedCount } from "./counts";
import { withoutInvisible } from "./line";
import { nodesOf } from "./outline";
import type { Tree } from "./tree";

/** The report for people: what was found, how it compares with the header, and what was left out. */
export function describeTree({ outline, lines, counts, warnings }: Tree): string {
  const layers = outline.layers.map((layer) => ({ layer, nodes: [...nodesOf(layer)] }));
  const entries = layers.flatMap(({ layer, nodes }) => [
    ...(layer.line === null ? [] : [layer]),
    ...nodes.map(({ node }) => node),
  ]);
  const nodeCount = layers.reduce((sum, { nodes }) => sum + nodes.length, 0);
  const deeper = layers.flatMap(({ nodes }) => nodes).filter(({ under }) => under.length).length;
  const empty = layers.filter(({ nodes }) => !nodes.length).length;

  const report = [`${outline.title}${percent(outline.completion)}`, `id: ${outline.id}`, ""];
  report.push(`${plural(layers.length, "layer")}, ${plural(nodeCount, "node")}`);
  for (const { layer, nodes } of layers) {
    const place = layer.line === null ? "not in the file, which has one level" : `line ${layer.line}`;
    report.push(`  ${layer.title}${percent(layer.completion)}: ${plural(nodes.length, "node")} (${place})`);
  }
  if (deeper) report.push(`  ${plural(deeper, "node")} below another node; a roadmap file lists them after it.`);

  const labels = new Map<string, number>();
  for (const { labels: own } of entries) for (const label of own) labels.set(label, (labels.get(label) ?? 0) + 1);
  if (labels.size) {
    const unlabelled = entries.filter(({ labels: own }) => !own.length).length;
    report.push("", "Labels");
    for (const [label, amount] of labels) report.push(`  [${label}]: ${amount}`);
    report.push(`  without a label: ${unlabelled}`);
  }

  report.push("", "Counts in the header");
  if (!counts.length) report.push("  none stated");
  for (const count of counts) report.push(`  ${describeCount(count)}`);
  if (empty && counts.some(({ stated, found }) => stated > found)) {
    report.push(`  ${plural(empty, "layer")} without any nodes, so the file may leave out what belongs there.`);
  }

  const textOf = (line: number) => withoutDrawing(lines[line - 1]?.text ?? "");
  const messages = new Map<string, number[]>();
  for (const { line, message } of warnings) {
    const same = messages.get(message) ?? [];
    same.push(line);
    messages.set(message, same);
  }
  if (messages.size) report.push("", "Please check");
  for (const [message, places] of messages) {
    report.push(`  ${message}: ${places.length}`);
    for (const line of places) report.push(`    line ${line}: ${textOf(line)}`);
  }

  const reasons = new Map<string, { line: number; text: string }[]>();
  for (const line of lines) {
    if (line.as !== "skipped") continue;
    const same = reasons.get(line.reason) ?? [];
    same.push(line);
    reasons.set(line.reason, same);
  }
  const amounts = { header: 0, layer: 0, node: 0, joined: 0, skipped: 0 };
  for (const { as } of lines) amounts[as] += 1;
  report.push("", `${plural(lines.length, "line")}: ${amounts.header} header, ${amounts.layer} layer, ${amounts.node} node, ${amounts.skipped} skipped${amounts.joined ? `, ${amounts.joined} joined` : ""}`);
  if (amounts.header) report.push(`  header: ${amounts.header}`);
  for (const { as, line, text } of lines) if (as === "header") report.push(`    line ${line}: ${text.trim()}`);
  if (amounts.joined) report.push(`  joined, the rest of a title: ${amounts.joined}`);
  for (const line of lines) if (line.as === "joined") report.push(`    line ${line.line}, to line ${line.to}: ${textOf(line.line)}`);
  for (const [reason, skipped] of reasons) {
    report.push(`  skipped, ${reason}: ${skipped.length}`);
    // Lines without words need no second look.
    if (reason === "blank" || reason === "only drawing") continue;
    for (const { line, text } of skipped) report.push(`    line ${line}: ${text.trim()}`);
  }
  return report.join("\n");
}

function describeCount({ type, stated, found, counted }: StatedCount): string {
  const summary = `${type}: ${stated} stated, ${found} found`;
  if (stated === found) return summary;
  const difference = stated > found ? `${stated - found} missing` : `${found - stated} more than stated`;
  const cause = counted === "label" && !found ? "; nothing in the file has this label" : "";
  return `${summary} (${difference}${cause})`;
}

/** "│   you start" without the bars, which mean nothing on a line of their own. */
const withoutDrawing = (text: string) => withoutInvisible(text).replace(/^[\s\u2500-\u257F|¦]+/, "").trim();

const percent = (value: number | null) => (value === null ? "" : ` ${value}%`);
const plural = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;

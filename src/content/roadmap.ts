import { checkFileName, parseFile, type ParsedFile } from "./parsed-file";
import { roadmapSchema, type Roadmap } from "./schemas";
import { readYaml } from "./yaml";

interface Outlined {
  id: string;
  line: number;
  requires: { id: string; line: number }[];
}

/** `file` is the path inside the vault: `Roadmaps/<roadmap-id>.yaml`. */
export function parseRoadmap(text: string, file: string): ParsedFile<Roadmap> {
  return parseFile(file, (draft) => {
    const { problems, uses, defines } = draft;
    const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const { lineOf, valueAt, ...result } = readYaml(source, roadmapSchema, problems, { firstLine: 1, ownerLine: 1 });
    checkFileName({ lineOf, valueAt, ...result }, problems);

    // Reads what it can from a roadmap with other mistakes, so ids are checked in the same pass.
    // The schema has reported whatever is not a list or has no id; here it only means that some
    // nodes are unknown.
    const listAt = (path: PropertyKey[]): unknown[] => {
      const list = valueAt(path);
      if (Array.isArray(list)) return list;
      draft.complete = false;
      return [];
    };
    const idAt = (path: PropertyKey[]) => {
      const id = valueAt(path);
      return typeof id === "string" ? { id, line: lineOf(path) } : undefined;
    };

    const nodes = new Map<string, Outlined>();
    const layers = new Set<string>();
    listAt(["layers"]).forEach((_, l) => {
      const layer = idAt(["layers", l, "id"]);
      if (layer && layers.has(layer.id)) {
        problems.error(layer.line, `The layer id "${layer.id}" is there twice.`, "Give every layer its own id.");
      }
      if (layer) layers.add(layer.id);
      listAt(["layers", l, "nodes"]).forEach((_, n) => {
        const path = ["layers", l, "nodes", n];
        const lesson = idAt([...path, "lesson"]);
        if (lesson) uses.push({ kind: "lesson", ...lesson });
        const node = idAt([...path, "id"]);
        if (!node) {
          draft.complete = false;
          return;
        }
        if (nodes.has(node.id)) {
          problems.error(node.line, `The node id "${node.id}" is there twice.`, "Give every node its own id.");
          return;
        }
        const required = valueAt([...path, "requires"]);
        const requires = Array.isArray(required)
          ? required.flatMap((_, r) => idAt([...path, "requires", r]) ?? [])
          : [];
        nodes.set(node.id, { ...node, requires });
        defines.push({ kind: "node", ...node, ...(lesson && { lesson }) });
      });
    });

    for (const node of draft.complete ? nodes.values() : []) {
      for (const { id, line } of node.requires) {
        if (nodes.has(id)) continue;
        const message = `"${node.id}" requires "${id}", which is not a node here.`;
        problems.error(line, message, "Correct the id, or add that node.");
      }
    }
    for (const { line, cycle } of findCycles(nodes)) {
      problems.error(line, `These nodes require each other: ${cycle.join(" → ")}.`, "Remove one of the requirements.");
    }
    return result.value;
  });
}

/** Each loop once, as the ids along it with the first one repeated at the end. */
function* findCycles(nodes: ReadonlyMap<string, Outlined>): Generator<{ line: number; cycle: string[] }> {
  const finished = new Set<string>();
  // The path from a start node to the current one. A list, as recursion would run out of stack.
  const trail: { node: Outlined; next: number }[] = [];
  const positions = new Map<string, number>();
  const enter = (node: Outlined) => {
    positions.set(node.id, trail.length);
    trail.push({ node, next: 0 });
  };

  for (const start of nodes.values()) {
    if (!finished.has(start.id)) enter(start);
    for (let current = trail.at(-1); current; current = trail.at(-1)) {
      const required = current.node.requires[current.next++];
      if (!required) {
        trail.pop();
        positions.delete(current.node.id);
        finished.add(current.node.id);
        continue;
      }
      const position = positions.get(required.id);
      const node = nodes.get(required.id);
      if (position !== undefined && node) {
        const cycle = [...trail.slice(position).map((step) => step.node.id), required.id];
        yield { line: node.line, cycle };
      } else if (node && !finished.has(node.id)) enter(node);
    }
  }
}

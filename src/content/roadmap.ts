import { z } from "zod";
import { checkFileName, type Mention, type ParsedFile } from "./lesson";
import { hasErrors } from "./problems";
import { roadmapSchema, type Roadmap } from "./schemas";
import { readYaml } from "./yaml";

// Reads what it can from a roadmap with other mistakes, so ids are checked in the same pass.
const list = <T extends z.ZodType>(item: T) => z.array(item).catch([]);
const anything = z.unknown().optional();
const outlineSchema = z.object({
  layers: list(
    z.object({
      id: anything,
      nodes: list(z.object({ id: anything, lesson: anything, requires: list(anything) })),
    }),
  ),
});

interface Outlined {
  id: string;
  line: number;
  requires: { id: string; line: number }[];
}

/** `file` is the path inside the vault: `Roadmaps/<roadmap-id>.yaml`. */
export function parseRoadmap(text: string, file: string): ParsedFile<Roadmap> {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const result = readYaml(source, roadmapSchema, { file, firstLine: 1, ownerLine: 1 });
  const { problems, lineOf } = result;
  const uses: Mention[] = [];
  const add = (line: number, message: string, fix: string) => {
    problems.push({ severity: "error", file, line, message, fix });
  };
  checkFileName(result, file, problems);

  const nodes = new Map<string, Outlined>();
  const layers = new Set<string>();
  outlineSchema.safeParse(result.raw).data?.layers.forEach((layer, l) => {
    if (typeof layer.id === "string") {
      if (layers.has(layer.id)) {
        add(lineOf(["layers", l, "id"]), `The layer id "${layer.id}" is there twice.`, "Give every layer its own id.");
      }
      layers.add(layer.id);
    }
    layer.nodes.forEach((node, n) => {
      const path = ["layers", l, "nodes", n];
      if (typeof node.lesson === "string") {
        uses.push({ kind: "lesson", id: node.lesson, line: lineOf([...path, "lesson"]) });
      }
      if (typeof node.id !== "string") return;
      const line = lineOf([...path, "id"]);
      if (nodes.has(node.id)) {
        add(line, `The node id "${node.id}" is there twice.`, "Give every node its own id.");
        return;
      }
      const requires = node.requires.flatMap((id, r) =>
        typeof id === "string" ? [{ id, line: lineOf([...path, "requires", r]) }] : [],
      );
      nodes.set(node.id, { id: node.id, line, requires });
    });
  });

  for (const node of nodes.values()) {
    for (const { id, line } of node.requires) {
      if (!nodes.has(id)) {
        add(line, `"${node.id}" requires "${id}", which is not a node here.`, "Correct the id, or add that node.");
      }
    }
  }
  for (const cycle of findCycles(nodes)) {
    const first = nodes.get(cycle[0] ?? "");
    add(first?.line ?? 1, `These nodes require each other: ${cycle.join(" → ")}.`, "Remove one of the requirements.");
  }

  problems.sort((a, b) => a.line - b.line);
  return {
    value: hasErrors(problems) ? undefined : result.value,
    problems,
    uses,
    defines: [...nodes.values()].map(({ id, line }) => ({ kind: "node", id, line })),
  };
}

/** Each loop once, as the ids along it with the first one repeated at the end. */
function findCycles(nodes: ReadonlyMap<string, Outlined>): string[][] {
  const cycles: string[][] = [];
  const finished = new Set<string>();
  const trail: string[] = [];

  function visit(id: string) {
    const start = trail.indexOf(id);
    if (start >= 0) {
      cycles.push([...trail.slice(start), id]);
      return;
    }
    if (finished.has(id)) return;
    trail.push(id);
    for (const required of nodes.get(id)?.requires ?? []) visit(required.id);
    trail.pop();
    finished.add(id);
  }
  for (const id of nodes.keys()) visit(id);
  return cycles;
}

import type { Roadmap, RoadmapNode } from "@/content";
import { minutesFor, type PlannerInput } from "./input";

/**
 * `next` is the first open node while nothing is started, `locked` needs another node first, `coming`
 * has no lesson yet, and `broken` has one that cannot be opened.
 */
export type NodeState = "done" | "started" | "next" | "open" | "locked" | "coming" | "broken";

export interface MappedNode {
  id: string;
  /** The lesson's title where it can be opened, so that a lesson has one name everywhere. Else the node's own. */
  title: string;
  /** The node's own title, where the lesson has another one. */
  topic: string | null;
  state: NodeState;
  /** Set when it can be opened. */
  lessonId: string | null;
  /** The whole time box, or what is left of a started lesson. */
  minutes: number;
  difficulty: number;
  /** Share of job postings, 0 to 1. */
  demand: number | null;
  requires: { id: string; title: string; isDone: boolean }[];
  /** For a locked node: the open or started one that leads to it. */
  neededFirst: { id: string; title: string } | null;
}

export interface MappedLayer {
  id: string;
  title: string;
  done: number;
  total: number;
  nodes: MappedNode[];
}

export interface MappedRoadmap {
  done: number;
  total: number;
  /**
   * Where the learner is: the started node, else the next one. When neither exists, the first node that
   * is still coming after the last done one.
   */
  hereId: string | null;
  layers: MappedLayer[];
}

type Context = Omit<PlannerInput, "roadmaps" | "hasBrokenRoadmap">;

/** The lesson's title where it can be opened, else the node's own. */
export const titleOfNode = ({ lesson, title }: RoadmapNode, lessons: ReadonlyMap<string, { title: string }>): string =>
  (lesson === undefined ? undefined : lessons.get(lesson)?.title) ?? title;

/** The nodes of a roadmap at this depth and every started one, each with its state. */
export function mapRoadmap(roadmap: Roadmap, context: Context): MappedRoadmap {
  const { depth, lessons, progress } = context;
  const all = roadmap.layers.flatMap(({ nodes }) => nodes);
  const byId = new Map(all.map((node) => [node.id, node]));
  const isInDepth = (node: RoadmapNode) => depth === "deep" || node.depth === "job-ready";
  const outlineOf = (node: RoadmapNode) => (node.lesson === undefined ? undefined : lessons.get(node.lesson));
  const titleOf = (node: RoadmapNode) => titleOfNode(node, lessons);
  const recordOf = (node: RoadmapNode) => (node.lesson === undefined ? undefined : progress.get(node.lesson));
  const isDone = (node: RoadmapNode) => recordOf(node)?.status === "done";

  /**
   * The undone lessons that must come first. A node nobody can do here now (no lesson yet, a broken
   * one, or outside this depth) cannot hold anything back, but what it needs itself still counts.
   */
  const blockersOf = (node: RoadmapNode): RoadmapNode[] => {
    const found = new Map<string, RoadmapNode>();
    const seen = new Set<string>();
    const queue = [...node.requires];
    for (const id of queue) {
      const required = byId.get(id);
      if (!required || seen.has(id)) continue;
      seen.add(id);
      if (isDone(required)) continue;
      if (required.lesson !== undefined && lessons.has(required.lesson) && isInDepth(required)) found.set(id, required);
      else queue.push(...required.requires);
    }
    return [...found.values()];
  };
  /** Follows the blockers down to one that can be done now. */
  const leadTo = (node: RoadmapNode): RoadmapNode => {
    const seen = new Set<string>();
    let current = node;
    for (;;) {
      const next = blockersOf(current).find(({ id }) => !seen.has(id));
      if (!next) return current;
      seen.add(next.id);
      current = next;
    }
  };

  const stateOf = (node: RoadmapNode): Exclude<NodeState, "next"> => {
    if (isDone(node)) return "done";
    if (node.lesson === undefined) return "coming";
    if (!lessons.has(node.lesson)) return "broken";
    if (recordOf(node)) return "started";
    return blockersOf(node).length ? "locked" : "open";
  };

  const isShown = (node: RoadmapNode) => isInDepth(node) || stateOf(node) === "started";

  const map = (node: RoadmapNode): MappedNode => {
    const state = stateOf(node);
    const outline = outlineOf(node);
    const title = titleOf(node);
    const first = state === "locked" ? leadTo(node) : undefined;
    const record = state === "started" ? recordOf(node) : undefined;
    const left = record ? record.lastStep + 1 - record.step : outline?.steps;
    return {
      id: node.id,
      title,
      topic: title === node.title ? null : node.title,
      state,
      lessonId: outline ? (node.lesson ?? null) : null,
      minutes: outline && left ? minutesFor(outline, left) : node.minutes,
      difficulty: node.difficulty,
      demand: node.demand ?? null,
      requires: node.requires.flatMap((id) => {
        const required = byId.get(id);
        return required ? { id, title: titleOf(required), isDone: isDone(required) } : [];
      }),
      neededFirst: first ? { id: first.id, title: titleOf(first) } : null,
    };
  };

  const layers = roadmap.layers.flatMap(({ id, title, nodes }) => {
    const mapped = nodes.filter(isShown).map(map);
    return mapped.length ? { id, title, ...countDone(mapped), nodes: mapped } : [];
  });
  const nodes = layers.flatMap((layer) => layer.nodes);
  const touchedAt = ({ lessonId }: MappedNode) => progress.get(lessonId ?? "")?.touchedAt.getTime() ?? 0;
  const [started] = nodes.filter(({ state }) => state === "started").sort((a, b) => touchedAt(b) - touchedAt(a));
  const open = nodes.find(({ state }) => state === "open");
  if (!started && open) open.state = "next";
  const lastDone = nodes.findLastIndex(({ state }) => state === "done");
  const here = started ?? open ?? nodes.slice(lastDone + 1).find(({ state }) => state === "coming");
  return { ...countDone(nodes), hereId: here?.id ?? null, layers };
}

function countDone(nodes: readonly MappedNode[]) {
  return { done: nodes.filter(({ state }) => state === "done").length, total: nodes.length };
}

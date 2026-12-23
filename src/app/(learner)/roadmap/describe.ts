import type { Lesson } from "@/content";
import type { MappedNode, MappedRoadmap } from "@/planner";
import { count } from "@/words";

/** What the browser gets of a node: ready to show, and no more of the lesson than that. */
export interface ShownNode extends MappedNode {
  /** On the one node the roadmap points at. */
  marker: "You are here" | "Coming next" | null;
  /** The state in words, with the minutes where they help to choose. */
  status: string;
  /** What `requires` means here: it holds this node back, or it only comes before it. */
  requiresLabel: "Needs first" | "Builds on";
  lesson: { title: string; summary: string; outcome: string; inside: string; steps: string[] } | null;
}
export interface ShownLayer {
  id: string;
  title: string;
  progress: string;
  isDone: boolean;
  isHere: boolean;
  nodes: ShownNode[];
}

export function describeLayers(map: MappedRoadmap, lessons: ReadonlyMap<string, Lesson>): ShownLayer[] {
  return map.layers.map(({ id, title, done, total, nodes }) => ({
    id,
    title,
    progress: done === total ? "Done" : `${done} of ${total} lessons done`,
    isDone: done === total,
    isHere: nodes.some((node) => node.id === map.hereId),
    nodes: nodes.map((node) => {
      const isNextComing = node.id === map.hereId && node.state === "coming";
      return {
        ...node,
        marker: isNextComing ? "Coming next" : node.id === map.hereId ? "You are here" : null,
        status: isNextComing ? "Not written yet" : statusOf(node),
        requiresLabel: node.state === "locked" ? "Needs first" : "Builds on",
        lesson: describeLesson(lessons.get(node.lessonId ?? "")),
      };
    }),
  }));
}

function statusOf({ state, minutes, neededFirst }: MappedNode): string {
  switch (state) {
    case "done":
      return "Done";
    case "started":
      return `Started, ${minutes} min left`;
    case "next":
      return `Next, ${minutes} min`;
    case "open":
      return `Open, ${minutes} min`;
    case "locked":
      return neededFirst ? `After ${neededFirst.title}` : "Needs something first";
    case "coming":
      return "Coming";
    case "broken":
      return "Needs a fix";
  }
}

function describeLesson(lesson: Lesson | undefined): ShownNode["lesson"] {
  if (!lesson) return null;
  const { title, summary, outcome, steps } = lesson;
  const parts = steps.flatMap(({ core }) => core);
  const amount = (kind: (typeof parts)[number]["kind"], word: string) => {
    const found = parts.filter((part) => part.kind === kind).length;
    return found ? [count(found, word)] : [];
  };
  const extras = [
    ...amount("scene", "scene"),
    ...amount("board", "board"),
    ...amount("exercise", "exercise"),
    ...amount("question", "question"),
  ];
  const inside = [count(steps.length, "step"), ...extras].join(", ").replace(/, ([^,]*)$/, " and $1");
  return { title, summary, outcome, inside, steps: steps.map((step) => step.title) };
}

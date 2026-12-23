import { ContentError, ContentSourceError, getContentStatus, getLesson, getRoadmaps, type Lesson, type Roadmap } from "@/content";
import type { PlannerInput } from "@/planner";
import { getChoices, getProgress, type Choices } from "@/progress";
import { getToday } from "./today";

export interface LearningState {
  kind: "ready";
  choices: Choices;
  /** Lessons on a roadmap that can be opened, by id. */
  lessons: ReadonlyMap<string, Lesson>;
  input: PlannerInput;
}

/** Why there is no roadmap to show. */
export interface NoRoadmap {
  kind: "no-vault" | "no-roadmap" | "broken-roadmap" | "unreadable-vault";
}

/** Everything Today and Roadmap are made from. */
export async function getLearningState(learnerId: string): Promise<LearningState | NoRoadmap> {
  let roadmaps: Roadmap[];
  let hasBrokenRoadmap: boolean;
  try {
    roadmaps = await getRoadmaps();
    const status = await getContentStatus();
    if (!roadmaps.length) return { kind: status ? "no-roadmap" : "no-vault" };
    hasBrokenRoadmap = status?.hasBrokenRoadmap ?? false;
  } catch (error) {
    if (error instanceof ContentError) return { kind: "broken-roadmap" };
    if (error instanceof ContentSourceError) return { kind: "unreadable-vault" };
    throw error;
  }
  const lessons = await readLessons(roadmaps);
  const [choices, progress] = await Promise.all([
    getChoices(learnerId, await getToday()),
    getProgress(learnerId, lessons.values()),
  ]);
  const outlines = new Map(
    [...lessons].map(([id, { title, timeBox, steps }]) => [id, { title, timeBox, steps: steps.length }]),
  );
  const input = { roadmaps, hasBrokenRoadmap, depth: choices.depth, lessons: outlines, progress };
  return { kind: "ready", choices, lessons, input };
}

async function readLessons(roadmaps: readonly Roadmap[]): Promise<Map<string, Lesson>> {
  const nodes = roadmaps.flatMap(({ layers }) => layers.flatMap((layer) => layer.nodes));
  const ids = new Set(nodes.flatMap(({ lesson }) => lesson ?? []));
  const lessons = new Map<string, Lesson>();
  for (const id of ids) {
    try {
      const lesson = await getLesson(id);
      if (lesson) lessons.set(id, lesson);
    } catch (error) {
      // One broken lesson leaves the rest of the roadmap usable; the vault's status names it.
      if (!(error instanceof ContentError)) throw error;
    }
  }
  return lessons;
}

import { ContentError, ContentSourceError, getContentStatus, getLesson, getRoadmaps, type Lesson, type Roadmap } from "@/content";
import type { PlannerInput } from "@/planner";
import { getChoices, getProgress, stepOf, type Choices } from "@/progress";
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
  try {
    roadmaps = await getRoadmaps();
    if (!roadmaps.length) return { kind: (await getContentStatus()) ? "no-roadmap" : "no-vault" };
  } catch (error) {
    if (error instanceof ContentError) return { kind: "broken-roadmap" };
    if (error instanceof ContentSourceError) return { kind: "unreadable-vault" };
    throw error;
  }
  const [choices, records, lessons] = await Promise.all([
    getChoices(learnerId, await getToday()),
    getProgress(learnerId),
    readLessons(roadmaps),
  ]);
  const progress: PlannerInput["progress"] = new Map(
    [...records].map(([id, record]) => {
      const lesson = lessons.get(id);
      return [id, { status: record.status, touchedAt: record.touchedAt, step: lesson ? stepOf(lesson, record) : 0 }];
    }),
  );
  const outlines = new Map(
    [...lessons].map(([id, { title, timeBox, steps }]) => [id, { title, timeBox, steps: steps.length }]),
  );
  return { kind: "ready", choices, lessons, input: { roadmaps, depth: choices.depth, lessons: outlines, progress } };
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

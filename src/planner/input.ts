import type { Roadmap, RoadmapNode } from "@/content";

/** What the planner needs to know of a lesson. */
export interface LessonOutline {
  title: string;
  /** Minutes. */
  timeBox: number;
  /** How many there are. */
  steps: number;
}

export interface PlannedProgress {
  status: "started" | "done";
  /** The step to go on from, counted from 0. */
  step: number;
  touchedAt: Date;
}

export interface PlannerInput {
  /** In the order they matter. */
  roadmaps: readonly Roadmap[];
  depth: RoadmapNode["depth"];
  /** Every lesson that can be opened, by id. A node whose lesson is not here has a broken one. */
  lessons: ReadonlyMap<string, LessonOutline>;
  /** By lesson id. A lesson that is not here is new. */
  progress: ReadonlyMap<string, PlannedProgress>;
}

/** Minutes for some of the steps. Steps count as equally long: a lesson only has one time box. */
export function minutesFor({ timeBox, steps }: LessonOutline, amount: number): number {
  return Math.max(1, Math.ceil((timeBox * amount) / steps));
}

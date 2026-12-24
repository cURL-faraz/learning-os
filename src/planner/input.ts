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
  /** The last step with something left to do. */
  lastStep: number;
  /** How many exercises and questions are left once every step was reached. 0 while there are steps to see. */
  exercisesLeft: number;
  questionsLeft: number;
  /** The step is the one of the stop mark. What is left can be before it. */
  isAtStop: boolean;
  touchedAt: Date;
}

export interface PlannerInput {
  /** Earlier ones are looked at first. The vault gives them in the order of their file names. */
  roadmaps: readonly Roadmap[];
  /** The vault has another roadmap, whose file cannot be read. */
  hasBrokenRoadmap: boolean;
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

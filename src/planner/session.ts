import { count } from "@/words";
import { minutesFor, type LessonOutline, type PlannerInput } from "./input";
import { mapRoadmap, type MappedNode, type NodeState } from "./map";

export interface LessonSession {
  kind: "lesson";
  lessonId: string;
  title: string;
  /** What the session takes, which can be more than asked for when even one step is longer. */
  minutes: number;
  /** The lesson was started before. */
  isResume: boolean;
  /** The session ends while something in the lesson is still left to do. */
  isPart: boolean;
  /** Counted from 1. */
  steps: { from: number; to: number; total: number };
  /** One line, in plain words. */
  reason: string;
}

export interface NoSession {
  kind: "nothing";
  /**
   * `job-ready-done`: only Deep lessons are left. `waiting`: everything that opens is done, and the rest
   * is not ready. `broken`: the next lesson is written, but its file has a mistake. `broken-roadmap`: a
   * roadmap cannot be read, so nobody knows what is left.
   */
  why: "all-done" | "job-ready-done" | "waiting" | "none-written" | "broken" | "broken-roadmap";
  /** Job-ready was asked for, and Deep has an open lesson. */
  hasDeep: boolean;
  reason: string;
}

export type Session = LessonSession | NoSession;

interface Candidate {
  lessonId: string;
  isStarted: boolean;
  outline: LessonOutline;
  /** Counted from 0. */
  step: number;
  /** The step after the last one with something left to do. */
  end: number;
  exercisesLeft: number;
}

/**
 * Chooses what to do in this many minutes: go on with a started lesson if its rest fits, else the first
 * open lesson that fits, else as many steps of the next lesson as fit, and at least one.
 */
export function planSession(minutes: number, input: PlannerInput): Session {
  const started = candidates(input, ["started"]).sort((a, b) => touchedAt(input, b) - touchedAt(input, a));
  const open = candidates(input, ["next", "open"]);
  const fits = (candidate: Candidate) => minutesLeft(candidate) <= minutes;

  const resumed = started.find(fits);
  if (resumed) return session(resumed, resumed.end, whyResume(resumed, minutes));
  const whole = open.find(fits);
  if (whole) return session(whole, whole.end, whyWhole(whole, minutes, started[0], open[0]));
  const next = started[0] ?? open[0];
  return next ? part(next, minutes) : { kind: "nothing", ...explain(input) };
}

const minutesLeft = ({ outline, step, end }: Candidate) => minutesFor(outline, end - step);

function whyResume({ step, exercisesLeft }: Candidate, minutes: number): string {
  if (exercisesLeft === 1) return "Only its exercise is left to do.";
  if (exercisesLeft) return `Only its ${count(exercisesLeft, "exercise")} are left to do.`;
  if (step === 0) return `You opened it before, and it fits in ${minutes} minutes.`;
  return "You are partway through, and the rest fits.";
}

function whyWhole(whole: Candidate, minutes: number, started?: Candidate, next?: Candidate): string {
  if (started) return `Your started lesson needs about ${count(minutesLeft(started), "minute")}; this one fits in ${minutes}.`;
  if (whole === next) return `It is next on your roadmap and fits in ${minutes} minutes.`;
  return `It is the first open lesson that fits in ${minutes} minutes.`;
}

function part(candidate: Candidate, minutes: number): LessonSession {
  const { outline, step, end, exercisesLeft } = candidate;
  const to = Math.min(end, step + Math.max(1, Math.floor((minutes * outline.steps) / outline.timeBox)));
  if (to === end && exercisesLeft) return session(candidate, to, whyResume(candidate, minutes));
  const first = minutesFor(outline, 1) > minutes ? "One step is the smallest part." : "A part that fits.";
  const all = count(minutesLeft(candidate), "minute");
  if (exercisesLeft) return session(candidate, to, `${first} The exercises that are left take about ${all}.`);
  return session(candidate, to, `${first} ${step ? "The rest of this lesson" : "The whole lesson"} is about ${all}.`);
}

function session(candidate: Candidate, to: number, reason: string): LessonSession {
  const { lessonId, isStarted, outline, step, end } = candidate;
  return {
    kind: "lesson",
    lessonId,
    title: outline.title,
    minutes: minutesFor(outline, to - step),
    isResume: isStarted,
    isPart: to < end,
    steps: { from: step + 1, to, total: outline.steps },
    reason,
  };
}

/** The nodes of each roadmap, in order. */
function nodesOf(input: PlannerInput, depth = input.depth): MappedNode[][] {
  return input.roadmaps.map((roadmap) => mapRoadmap(roadmap, { ...input, depth }).layers.flatMap(({ nodes }) => nodes));
}

/** Lessons in roadmap order, each once. */
function candidates(input: PlannerInput, states: NodeState[], depth?: PlannerInput["depth"]): Candidate[] {
  const found = new Map<string, Candidate>();
  for (const { state, lessonId } of nodesOf(input, depth).flat()) {
    const outline = input.lessons.get(lessonId ?? "");
    if (!lessonId || !outline || !states.includes(state) || found.has(lessonId)) continue;
    const record = input.progress.get(lessonId);
    found.set(lessonId, {
      lessonId,
      isStarted: state === "started",
      outline,
      step: record?.step ?? 0,
      end: record ? record.lastStep + 1 : outline.steps,
      exercisesLeft: record?.exercisesLeft ?? 0,
    });
  }
  return [...found.values()];
}

const touchedAt = ({ progress }: PlannerInput, { lessonId }: Candidate) => progress.get(lessonId)?.touchedAt.getTime() ?? 0;

const isDone = ({ state }: MappedNode) => state === "done";
const isBroken = ({ state }: MappedNode) => state === "broken";

/** On one of the roadmaps, the node to do now is broken: the first one after the last done, else the first. */
function isNextBroken(roadmaps: MappedNode[][]): boolean {
  return roadmaps.some((nodes) => {
    const ahead = nodes.slice(nodes.findLastIndex(isDone) + 1);
    const next = ahead[0] ?? nodes.find((node) => !isDone(node));
    return next !== undefined && isBroken(next);
  });
}

/** The broken lessons at this depth, each once, however many nodes point to it. */
function brokenLessons(input: PlannerInput, depth: PlannerInput["depth"]): Set<string> {
  const lessons = input.roadmaps.flatMap((roadmap) => {
    const mapped = mapRoadmap(roadmap, { ...input, depth }).layers.flatMap(({ nodes }) => nodes);
    const broken = new Set(mapped.filter(isBroken).map(({ id }) => id));
    return roadmap.layers.flatMap(({ nodes }) => nodes).flatMap(({ id, lesson }) => broken.has(id) && lesson !== undefined ? lesson : []);
  });
  return new Set(lessons);
}

/** Why there is nothing to do at this depth. */
function explain(input: PlannerInput): Pick<NoSession, "why" | "hasDeep" | "reason"> {
  const roadmaps = nodesOf(input);
  const shown = roadmaps.flat();
  const withDeep = nodesOf(input, "deep");
  const all = withDeep.flat();
  const hasDeep = candidates(input, ["next", "open"], "deep").length > 0;

  if (input.hasBrokenRoadmap) {
    const reason = hasDeep
      ? "A roadmap has a mistake in its file, but Deep has a lesson that opens."
      : "A roadmap has a mistake in its file. There is no other lesson to start now.";
    return { why: "broken-roadmap", hasDeep, reason };
  }
  if (all.length && all.every(isDone)) {
    return { why: "all-done", hasDeep, reason: "Every lesson on your roadmap is done." };
  }
  if (shown.length && shown.every(isDone)) {
    const rest = hasDeep
      ? ", and Deep has more."
      : isNextBroken(withDeep)
        ? ", and the next Deep one has a mistake in its file."
        : all.some(isBroken)
          ? ". The rest of Deep is still coming or has a mistake in its file."
          : ", and the rest of Deep is still coming.";
    return { why: "job-ready-done", hasDeep, reason: `Every Job-ready lesson is done${rest}` };
  }
  if (isNextBroken(roadmaps)) {
    const reason = hasDeep
      ? "The next Job-ready lesson has a mistake in its file, but Deep has one that opens."
      : "The next lesson has a mistake in its file.";
    return { why: "broken", hasDeep, reason };
  }
  // The sentences below are about Job-ready when Deep has a lesson, and else about every lesson.
  const broken = brokenLessons(input, hasDeep ? input.depth : "deep").size;
  if (!(hasDeep ? shown : all).some(isDone)) {
    const reason = hasDeep
      ? `No Job-ready lesson ${broken ? "opens" : "is written"} yet, but Deep has one that opens.`
      : broken
        ? "The first lessons are still coming, and a later one has a mistake in its file."
        : "No lesson is written yet.";
    return { why: "none-written", hasDeep, reason };
  }
  const done = `Every ${hasDeep ? "Job-ready lesson" : "lesson"} ${broken ? "that opens" : "written so far"} is done`;
  if (hasDeep) return { why: "waiting", hasDeep, reason: `${done}, and Deep has more.` };
  const mistakes = broken === 1 ? "one more has a mistake in its file" : `${broken} more have mistakes in their files`;
  return { why: "waiting", hasDeep, reason: broken ? `${done}, and ${mistakes}.` : `${done}.` };
}

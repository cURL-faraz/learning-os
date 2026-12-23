import { minutesFor, type LessonOutline, type PlannerInput } from "./input";
import { mapRoadmap, type NodeState } from "./map";

export interface LessonSession {
  kind: "lesson";
  lessonId: string;
  title: string;
  /** What the session takes, which can be more than asked for when even one step is longer. */
  minutes: number;
  /** The lesson was started before. */
  isResume: boolean;
  /** The session ends before the lesson does. */
  isPart: boolean;
  /** Counted from 1. */
  steps: { from: number; to: number; total: number };
  /** One plain sentence. */
  reason: string;
}

export interface NoSession {
  kind: "nothing";
  /** `waiting`: everything written so far is done, and the rest is still coming. */
  why: "all-done" | "job-ready-done" | "waiting" | "none-written" | "broken";
  reason: string;
}

export type Session = LessonSession | NoSession;

interface Candidate {
  lessonId: string;
  isStarted: boolean;
  outline: LessonOutline;
  /** Counted from 0. */
  step: number;
}

/**
 * Chooses what to do in this many minutes: go on with a started lesson if its rest fits, else the first
 * open lesson that fits, else as many steps of the next lesson as fit, and at least one.
 */
export function planSession(minutes: number, input: PlannerInput): Session {
  // Someone who switched to Job-ready can still finish a Deep lesson they started.
  const started = candidates(input, ["started"], "deep").sort((a, b) => touchedAt(input, b) - touchedAt(input, a));
  const open = candidates(input, ["next", "open"], input.depth);
  const fits = ({ outline, step }: Candidate) => minutesFor(outline, outline.steps - step) <= minutes;

  const resumed = started.find(fits);
  if (resumed) {
    const left = minutesFor(resumed.outline, resumed.outline.steps - resumed.step);
    return session(resumed, resumed.outline.steps, `You are partway through, with about ${count(left, "minute")} left.`);
  }
  const whole = open.find(fits);
  if (whole) {
    const isNext = whole === open[0] && !started.length;
    const reason = isNext
      ? `It is next on your roadmap and fits in ${minutes} minutes.`
      : `It is the first open lesson that fits in ${minutes} minutes.`;
    return session(whole, whole.outline.steps, reason);
  }
  const next = started[0] ?? open[0];
  return next ? part(next, minutes) : { kind: "nothing", ...explain(input) };
}

function part(candidate: Candidate, minutes: number): LessonSession {
  const { isStarted, outline, step } = candidate;
  const amount = Math.max(1, Math.floor((minutes * outline.steps) / outline.timeBox));
  const all = minutesFor(outline, outline.steps - step);
  const isLong = minutesFor(outline, 1) > minutes;
  const what = isStarted ? "The rest of this lesson" : "The whole lesson";
  const reason = isLong
    ? `${what} takes about ${all} minutes, and one step is its smallest part.`
    : `${what} takes about ${all} minutes, so this is a part that fits.`;
  return session(candidate, step + amount, reason);
}

function session({ lessonId, isStarted, outline, step }: Candidate, to: number, reason: string): LessonSession {
  return {
    kind: "lesson",
    lessonId,
    title: outline.title,
    minutes: minutesFor(outline, to - step),
    isResume: isStarted,
    isPart: to < outline.steps,
    steps: { from: step + 1, to, total: outline.steps },
    reason,
  };
}

function statesOf(input: PlannerInput, depth = input.depth) {
  return input.roadmaps.flatMap((roadmap) => mapRoadmap(roadmap, { ...input, depth }).layers.flatMap(({ nodes }) => nodes));
}

/** Lessons in roadmap order, each once. */
function candidates(input: PlannerInput, states: NodeState[], depth: PlannerInput["depth"]): Candidate[] {
  const found = new Map<string, Candidate>();
  for (const { state, lessonId } of statesOf(input, depth)) {
    const outline = input.lessons.get(lessonId ?? "");
    if (!lessonId || !outline || !states.includes(state) || found.has(lessonId)) continue;
    found.set(lessonId, { lessonId, isStarted: state === "started", outline, step: input.progress.get(lessonId)?.step ?? 0 });
  }
  return [...found.values()];
}

const touchedAt = ({ progress }: PlannerInput, { lessonId }: Candidate) => progress.get(lessonId)?.touchedAt.getTime() ?? 0;

/** Why there is nothing to do. */
function explain(input: PlannerInput): Pick<NoSession, "why" | "reason"> {
  const states = new Set(statesOf(input).map(({ state }) => state));
  if (states.has("broken")) return { why: "broken", reason: "The next lesson has a mistake in its file." };
  if (candidates(input, ["next", "open"], "deep").length) {
    return { why: "job-ready-done", reason: "Every Job-ready lesson is done, and Deep has more." };
  }
  if (!states.has("done")) return { why: "none-written", reason: "No lesson is written yet." };
  if (states.has("coming")) return { why: "waiting", reason: "Every lesson written so far is done." };
  return { why: "all-done", reason: "Every lesson on your roadmap is done." };
}

const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;

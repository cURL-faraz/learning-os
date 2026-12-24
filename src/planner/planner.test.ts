import { expect, test } from "vitest";
import type { Roadmap, RoadmapNode } from "@/content";
import { mapRoadmap, planSession, type PlannedProgress, type PlannerInput } from "./index";

type NodeSpec = Partial<RoadmapNode> & { id: string };
const node = (spec: NodeSpec): RoadmapNode => ({
  title: spec.id.toUpperCase(),
  depth: "job-ready",
  minutes: 25,
  difficulty: 1,
  requires: [],
  ...spec,
});
/** One layer; a node's lesson has the node's id unless the spec says `lesson: undefined`. */
const roadmap = (specs: NodeSpec[], id = "r"): Roadmap => ({
  id,
  title: id,
  layers: [{ id: "layer", title: "Layer", nodes: specs.map((spec) => node({ lesson: spec.id, ...spec })) }],
});
const coming = { lesson: undefined };

type Done = "done" | { step: number; at?: number; lastStep?: number; exercisesLeft?: number; questionsLeft?: number; isAtStop?: boolean };
function input(
  specs: NodeSpec[],
  lessons: Record<string, [timeBox: number, steps: number]>,
  progress: Record<string, Done> = {},
  rest: Partial<PlannerInput> = {},
): PlannerInput {
  return {
    roadmaps: [roadmap(specs)],
    hasBrokenRoadmap: false,
    depth: "job-ready",
    lessons: new Map(
      Object.entries(lessons).map(([id, [timeBox, steps]]) => [id, { title: `Lesson ${id}`, timeBox, steps }]),
    ),
    progress: new Map(
      Object.entries(progress).map(([id, done]): [string, PlannedProgress] => {
        const rest = { lastStep: (lessons[id]?.[1] ?? 1) - 1, exercisesLeft: 0, questionsLeft: 0, isAtStop: false };
        if (done === "done") return [id, { ...rest, status: "done", step: 0, touchedAt: new Date(0) }];
        const { at = 0, ...place } = done;
        return [id, { ...rest, status: "started", touchedAt: new Date(at), ...place }];
      }),
    ),
    ...rest,
  };
}

const ab: NodeSpec[] = [{ id: "a" }, { id: "b" }];

test.each<[string, number, PlannerInput, object]>([
  [
    "a started lesson whose rest fits comes first",
    15,
    input(ab, { a: [10, 5], b: [30, 10] }, { b: { step: 5 } }),
    { kind: "lesson", lessonId: "b", isResume: true, isPart: false, minutes: 15, steps: { from: 6, to: 10, total: 10 } },
  ],
  [
    "of two started lessons, the last one touched",
    50,
    input(ab, { a: [10, 5], b: [10, 5] }, { a: { step: 1, at: 1 }, b: { step: 1, at: 2 } }),
    { lessonId: "b", isResume: true },
  ],
  [
    "of two started lessons, the one that fits",
    10,
    input(ab, { a: [10, 5], b: [50, 5] }, { a: { step: 1, at: 1 }, b: { step: 1, at: 2 } }),
    { lessonId: "a", isResume: true, isPart: false },
  ],
  [
    "a started lesson that does not fit gives way to a whole one that does",
    10,
    input(ab, { a: [50, 5], b: [10, 5] }, { a: { step: 1 } }),
    { lessonId: "b", isResume: false, isPart: false, steps: { from: 1, to: 5, total: 5 } },
  ],
  ["the first open lesson that fits", 25, input(ab, { a: [25, 5], b: [10, 5] }), { lessonId: "a", minutes: 25 }],
  ["a later one, when the first is too long", 10, input(ab, { a: [25, 5], b: [10, 5] }), { lessonId: "b" }],
  [
    "a lesson that needs something first is skipped, even if it fits",
    10,
    input([{ id: "a" }, { id: "b", requires: ["a"] }], { a: [25, 5], b: [10, 5] }),
    { lessonId: "a", isPart: true, minutes: 10, steps: { from: 1, to: 2, total: 5 } },
  ],
  [
    "once that is done, it is open",
    10,
    input([{ id: "a" }, { id: "b", requires: ["a"] }], { a: [25, 5], b: [10, 5] }, { a: "done" }),
    { lessonId: "b" },
  ],
  [
    "nothing fits: the next part of the started lesson",
    10,
    input(ab, { a: [50, 10], b: [50, 10] }, { b: { step: 3 } }),
    { lessonId: "b", isResume: true, isPart: true, minutes: 10, steps: { from: 4, to: 5, total: 10 } },
  ],
  [
    "not even one step fits: one step",
    10,
    input([{ id: "a" }], { a: [90, 3] }),
    { lessonId: "a", isPart: true, minutes: 30, steps: { from: 1, to: 1, total: 3 } },
  ],
  [
    "a node without a lesson does not block what comes after it",
    25,
    input([{ id: "a", ...coming }, { id: "b", requires: ["a"] }], { b: [10, 5] }),
    { lessonId: "b" },
  ],
  [
    "but what that node needs still does",
    25,
    input(
      [{ id: "c", requires: ["b"] }, { id: "b", requires: ["a"], ...coming }, { id: "a" }],
      { a: [10, 5], c: [10, 5] },
    ),
    { lessonId: "a" },
  ],
  [
    "a Deep lesson is left out of Job-ready",
    25,
    input([{ id: "a", depth: "deep" }, { id: "b" }], { a: [10, 5], b: [10, 5] }),
    { lessonId: "b" },
  ],
  [
    "a Deep lesson is part of Deep",
    25,
    input([{ id: "a", depth: "deep" }, { id: "b" }], { a: [10, 5], b: [10, 5] }, {}, { depth: "deep" }),
    { lessonId: "a" },
  ],
  [
    "a started Deep lesson is resumed in Job-ready too",
    25,
    input([{ id: "a", depth: "deep" }, { id: "b" }], { a: [10, 5], b: [10, 5] }, { a: { step: 1 } }),
    { lessonId: "a", isResume: true },
  ],
  [
    "only the exercise is left: its step, and not the ones already seen after it",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 3, lastStep: 3, exercisesLeft: 1 } }),
    { isResume: true, isPart: false, minutes: 5, steps: { from: 4, to: 4, total: 10 }, reason: "Only 1 exercise is left to do." },
  ],
  [
    "several exercises are left",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 3, lastStep: 5, exercisesLeft: 2 } }),
    { isPart: false, minutes: 15, steps: { from: 4, to: 6, total: 10 }, reason: "Only 2 exercises are left to do." },
  ],
  [
    "more exercises are left than fit",
    10,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 3, lastStep: 7, exercisesLeft: 2 } }),
    { isPart: true, steps: { from: 4, to: 5, total: 10 }, reason: "Only 2 exercises are left to do." },
  ],
  [
    "only questions are left: the first step with one",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 4, lastStep: 8, questionsLeft: 3 } }),
    { isResume: true, isPart: false, steps: { from: 5, to: 9, total: 10 }, reason: "Only 3 questions are left to do." },
  ],
  [
    "an exercise and a question are left",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 8, lastStep: 9, exercisesLeft: 1, questionsLeft: 1 } }),
    { reason: "Only 1 exercise and 1 question are left to do." },
  ],
  [
    "a stop mark after the only exercise that is left",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 9, lastStep: 9, exercisesLeft: 1, isAtStop: true } }),
    { steps: { from: 10, to: 10, total: 10 }, reason: "You stopped at step 10, and 1 exercise is left to do." },
  ],
  [
    "a stop mark, and steps that were not seen yet",
    25,
    input([{ id: "a" }], { a: [50, 10] }, { a: { step: 6, isAtStop: true } }),
    { steps: { from: 7, to: 10, total: 10 }, reason: "You stopped at step 7." },
  ],
])("%s", (_, minutes, from, expected) => {
  const session = planSession(minutes, from);
  expect(session).toMatchObject(expected);
  expectCalm(session.reason);
  if (session.kind === "lesson" && session.timing) expectCalm(session.timing);
});

test.each<[string, number, [timeBox: number, steps: number], Done | undefined, string | null]>([
  ["only an exercise is left", 25, [50, 10], { step: 3, lastStep: 3, exercisesLeft: 1 }, null],
  ["more is left than fits", 10, [50, 10], { step: 3, lastStep: 9, questionsLeft: 2 }, null],
  ["the whole lesson fits", 25, [10, 5], undefined, "You have 25 minutes, and the whole lesson takes about 10."],
  ["it is split", 10, [25, 5], undefined, "You have 10 minutes, so this 25-minute lesson is split, and this part takes about 10."],
  ["a later part", 10, [50, 10], { step: 3 }, "You have 10 minutes, so this 50-minute lesson is split, and this part takes about 10."],
  ["the rest fits", 10, [25, 5], { step: 3 }, "You have 10 minutes, and what is left of this 25-minute lesson takes about 10."],
  ["one step is longer", 10, [60, 3], undefined, "You have 10 minutes, but one step of this 60-minute lesson takes about 20."],
  ["the last step is longer", 10, [60, 3], { step: 2 }, "You have 10 minutes, but one step of this 60-minute lesson takes about 20."],
  ["one step is all there is", 10, [30, 1], undefined, "You have 10 minutes, but this lesson is a single step of about 30."],
])("the chosen time against the time box: %s", (_, minutes, lesson, progress, timing) => {
  const session = planSession(minutes, input([{ id: "a" }], { a: lesson }, progress && { a: progress }));
  expect(session).toMatchObject({ timing });
});

/** One line: a plain sentence, or two short ones. No guilt, and no "1 minutes". */
function expectCalm(reason: string) {
  expect(reason).toMatch(/^[A-Z][^.!?]*\.( [A-Z][^.!?]*\.)?$/);
  expect(reason.length).toBeLessThan(100);
  expect(reason).not.toMatch(/streak|missed|behind|\blate\b|should|only \d+ min|\b1 minutes/i);
}

const deep: Partial<NodeSpec> = { depth: "deep" };
test.each<[string, PlannerInput, object]>([
  [
    "everything done",
    input(ab, { a: [10, 5], b: [10, 5] }, { a: "done", b: "done" }),
    { why: "all-done", hasDeep: false, reason: "Every lesson on your roadmap is done." },
  ],
  [
    "Job-ready done, Deep open",
    input([{ id: "a" }, { id: "b", ...deep }], { a: [10, 5], b: [10, 5] }, { a: "done" }),
    { why: "job-ready-done", hasDeep: true, reason: "Every Job-ready lesson is done, and Deep has more." },
  ],
  [
    "Job-ready done, Deep coming",
    input([{ id: "a" }, { id: "b", ...deep, ...coming }], { a: [10, 5] }, { a: "done" }),
    { why: "job-ready-done", hasDeep: false, reason: "Every Job-ready lesson is done, and the rest of Deep is still coming." },
  ],
  [
    "Job-ready done, Deep broken",
    input([{ id: "a" }, { id: "b", ...deep }], { a: [10, 5] }, { a: "done" }),
    { why: "job-ready-done", hasDeep: false, reason: "Every Job-ready lesson is done, and the next Deep one has a mistake in its file." },
  ],
  [
    "Job-ready and Deep done",
    input([{ id: "a" }, { id: "b", ...deep }], { a: [10, 5], b: [10, 5] }, { a: "done", b: "done" }),
    { why: "all-done" },
  ],
  [
    "everything written is done",
    input([{ id: "a" }, { id: "b", ...coming }], { a: [10, 5] }, { a: "done" }),
    { why: "waiting", hasDeep: false, reason: "Every lesson written so far is done." },
  ],
  [
    "Job-ready still coming, Deep open",
    input([{ id: "a" }, { id: "b", ...coming }, { id: "c", ...deep }], { a: [10, 5], c: [10, 5] }, { a: "done" }),
    { why: "waiting", hasDeep: true, reason: "Every Job-ready lesson written so far is done, and Deep has more." },
  ],
  [
    "a broken lesson after one that is coming is not the next one",
    input([{ id: "a" }, { id: "b", ...coming }, { id: "c" }], { a: [10, 5] }, { a: "done" }),
    { why: "waiting", reason: "Every lesson that opens is done, and one more has a mistake in its file." },
  ],
  [
    "the next lesson is broken",
    input([{ id: "z", ...coming }, { id: "a" }, { id: "b" }], { a: [10, 5] }, { a: "done" }),
    { why: "broken", hasDeep: false, reason: "The next lesson has a mistake in its file." },
  ],
  [
    "the next Job-ready lesson is broken, Deep is open",
    input([{ id: "a" }, { id: "b" }, { id: "c", ...deep }], { a: [10, 5], c: [10, 5] }, { a: "done" }),
    { why: "broken", hasDeep: true, reason: "The next Job-ready lesson has a mistake in its file, but Deep has one that opens." },
  ],
  [
    "Job-ready written so far is done, and a Deep one is broken",
    input([{ id: "a" }, { id: "b", ...coming }, { id: "c", ...deep }], { a: [10, 5] }, { a: "done" }),
    { why: "waiting", hasDeep: false, reason: "Every lesson that opens is done, and one more has a mistake in its file." },
  ],
  [
    "no lesson opens, and a Deep one is broken",
    input([{ id: "a", ...coming }, { id: "b", ...deep }], {}),
    { why: "none-written", reason: "The first lessons are still coming, and a later one has a mistake in its file." },
  ],
  [
    "a broken lesson shared by two roadmaps is one",
    input([], { a: [10, 5] }, { a: "done" }, {
      roadmaps: ["one", "two"].map((id) => roadmap([{ id: "a" }, { id: `${id}-b`, ...coming }, { id: `${id}-c`, lesson: "c" }], id)),
    }),
    { why: "waiting", reason: "Every lesson that opens is done, and one more has a mistake in its file." },
  ],
  [
    "two broken lessons",
    input([{ id: "a" }, { id: "b", ...coming }, { id: "c" }, { id: "d" }], { a: [10, 5] }, { a: "done" }),
    { why: "waiting", reason: "Every lesson that opens is done, and 2 more have mistakes in their files." },
  ],
  [
    "Job-ready done, Deep first coming and then broken",
    input([{ id: "a" }, { id: "b", ...deep, ...coming }, { id: "c", ...deep }], { a: [10, 5] }, { a: "done" }),
    {
      why: "job-ready-done",
      reason: "Every Job-ready lesson is done. The rest of Deep is still coming or has a mistake in its file.",
    },
  ],
  [
    "everything done, but a roadmap cannot be read",
    input([{ id: "a" }], { a: [10, 5] }, { a: "done" }, { hasBrokenRoadmap: true }),
    { why: "broken-roadmap", hasDeep: false, reason: "A roadmap has a mistake in its file. There is no other lesson to start now." },
  ],
  [
    "Job-ready done, Deep open, but a roadmap cannot be read",
    input([{ id: "a" }, { id: "b", ...deep }], { a: [10, 5], b: [10, 5] }, { a: "done" }, { hasBrokenRoadmap: true }),
    { why: "broken-roadmap", hasDeep: true, reason: "A roadmap has a mistake in its file, but Deep has a lesson that opens." },
  ],
  ["the only lesson is broken", input([{ id: "a" }], {}), { why: "broken" }],
  ["no lesson is written", input([{ id: "a", ...coming }], {}), { why: "none-written", reason: "No lesson is written yet." }],
  [
    "no Job-ready lesson is written, Deep is open",
    input([{ id: "a", ...coming }, { id: "b", ...deep }], { b: [10, 5] }),
    { why: "none-written", hasDeep: true, reason: "No Job-ready lesson is written yet, but Deep has one that opens." },
  ],
  ["an empty roadmap", input([], {}), { why: "none-written" }],
  ["no roadmap", input([], {}, {}, { roadmaps: [] }), { why: "none-written" }],
])("nothing to do: %s", (_, from, expected) => {
  const session = planSession(25, from);
  expect(session).toMatchObject({ kind: "nothing", ...expected });
  expectCalm(session.reason);
});

test.each<[string, number, PlannerInput, string]>([
  ["partway", 25, input(ab, { a: [10, 5] }, { a: { step: 1 } }), "You are partway through."],
  ["only opened", 25, input(ab, { a: [10, 5] }, { a: { step: 0 } }), "You opened it before."],
  [
    "a started lesson that does not fit is not forgotten",
    25,
    input(ab, { a: [50, 25], b: [25, 5] }, { a: { step: 6 } }),
    "Your started lesson needs about 38 minutes, and this one fits.",
  ],
  ["a part of a new lesson", 10, input(ab, { a: [25, 5] }), "It is next on your roadmap."],
  [
    "a part of a started lesson",
    10,
    input(ab, { a: [50, 10] }, { a: { step: 3 } }),
    "You are partway through.",
  ],
  ["a step longer than the time", 10, input(ab, { a: [90, 3] }), "It is next on your roadmap."],
])("the reason says what is true: %s", (_, minutes, from, reason) => {
  expect(planSession(minutes, from).reason).toBe(reason);
  expectCalm(reason);
});

test("a node shared by two roadmaps counts in both", () => {
  const from = input([], { a: [10, 5] }, { a: "done" });
  const one = roadmap([{ id: "a" }, { id: "b", ...coming }], "one");
  const two = roadmap([{ id: "a" }], "two");
  expect(mapRoadmap(one, from)).toMatchObject({ done: 1, total: 2 });
  expect(mapRoadmap(two, from)).toMatchObject({ done: 1, total: 1 });
});

test("every node has one state, and there is one place to be", () => {
  const specs: NodeSpec[] = [
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "d", requires: ["b", "a"] },
    { id: "e", ...coming },
    { id: "f" },
  ];
  const lessons = { a: [10, 5], b: [10, 5], c: [10, 5], d: [10, 5] } satisfies Record<string, [number, number]>;
  const states = (progress: Record<string, Done>) => {
    const { hereId, layers } = mapRoadmap(roadmap(specs), input([], lessons, progress));
    return [hereId, layers.flatMap(({ nodes }) => nodes.map(({ state }) => state))];
  };
  expect(states({ a: "done" })).toEqual(["b", ["done", "next", "open", "locked", "coming", "broken"]]);
  expect(states({ a: "done", c: { step: 1 } })).toEqual(["c", ["done", "open", "started", "locked", "coming", "broken"]]);
  expect(states({ a: "done", b: "done", c: "done", d: "done" })).toEqual([
    "e",
    ["done", "done", "done", "done", "coming", "broken"],
  ]);
  const { layers } = mapRoadmap(roadmap(specs), input([], lessons, { a: "done" }));
  expect(layers[0]?.nodes[3]).toMatchObject({
    requires: [
      { id: "b", title: "Lesson b", isDone: false },
      { id: "a", title: "Lesson a", isDone: true },
    ],
    neededFirst: { id: "b", title: "Lesson b" },
  });
});

test("Job-ready leaves out Deep nodes, and layers with nothing else", () => {
  const mixed: Roadmap = {
    id: "r",
    title: "r",
    layers: [
      { id: "one", title: "One", nodes: [node({ id: "a" }), node({ id: "b", depth: "deep" })] },
      { id: "two", title: "Two", nodes: [node({ id: "c", depth: "deep" })] },
    ],
  };
  const jobReady = mapRoadmap(mixed, input([], {}));
  expect(jobReady.layers.map(({ id, total }) => [id, total])).toEqual([["one", 1]]);
  expect(jobReady.total).toBe(1);
  expect(mapRoadmap(mixed, input([], {}, {}, { depth: "deep" })).total).toBe(3);
});

test("the next coming node is after the last done one, never back before it", () => {
  const here = (specs: NodeSpec[], progress: Record<string, Done>) =>
    mapRoadmap(roadmap(specs), input([], { a: [10, 5], b: [10, 5] }, progress)).hereId;
  const [y, z] = [{ id: "y", ...coming }, { id: "z", ...coming }];
  expect(here([y, { id: "a" }, { id: "b" }, z], { a: "done", b: "done" })).toBe("z");
  expect(here([y, { id: "a" }], { a: "done" })).toBeNull();
  expect(here([y, z], {})).toBe("y");
});

test("a started Deep node is shown in Job-ready too, and holds nothing back there", () => {
  const specs: NodeSpec[] = [{ id: "a", ...deep }, { id: "b", requires: ["a"] }, { id: "c", ...deep }];
  const from = input(specs, { a: [50, 5], b: [50, 5], c: [10, 5] }, { a: { step: 1 } });
  const map = mapRoadmap(roadmap(specs), from);
  expect(map.hereId).toBe("a");
  expect(map.layers[0]?.nodes.map(({ id, state }) => [id, state])).toEqual([["a", "started"], ["b", "open"]]);
  expect(planSession(50, from)).toMatchObject({ lessonId: "a", isResume: true });
});

test("the minutes left on the roadmap are those of the exercises, when only they are left", () => {
  const from = input([], { a: [50, 10] }, { a: { step: 3, lastStep: 3, exercisesLeft: 1 } });
  expect(mapRoadmap(roadmap([{ id: "a" }]), from).layers[0]?.nodes[0]).toMatchObject({ state: "started", minutes: 5 });
});

import { expect, test } from "vitest";
import type { Roadmap, RoadmapNode } from "@/content";
import { mapRoadmap, planSession, type PlannerInput } from "./index";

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

type Done = "done" | { step: number; at?: number };
function input(
  specs: NodeSpec[],
  lessons: Record<string, [timeBox: number, steps: number]>,
  progress: Record<string, Done> = {},
  rest: Partial<PlannerInput> = {},
): PlannerInput {
  return {
    roadmaps: [roadmap(specs)],
    depth: "job-ready",
    lessons: new Map(
      Object.entries(lessons).map(([id, [timeBox, steps]]) => [id, { title: `Lesson ${id}`, timeBox, steps }]),
    ),
    progress: new Map(
      Object.entries(progress).map(([id, done]) => [
        id,
        done === "done"
          ? { status: "done" as const, step: 0, touchedAt: new Date(0) }
          : { status: "started" as const, step: done.step, touchedAt: new Date(done.at ?? 0) },
      ]),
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
  ["everything done", 25, input(ab, { a: [10, 5], b: [10, 5] }, { a: "done", b: "done" }), { kind: "nothing", why: "all-done" }],
  [
    "Job-ready done, Deep still to do",
    25,
    input([{ id: "a" }, { id: "b", depth: "deep" }], { a: [10, 5], b: [10, 5] }, { a: "done" }),
    { kind: "nothing", why: "job-ready-done" },
  ],
  [
    "everything written is done",
    25,
    input([{ id: "a" }, { id: "b", ...coming }], { a: [10, 5] }, { a: "done" }),
    { kind: "nothing", why: "waiting" },
  ],
  ["no lesson is written", 25, input([{ id: "a", ...coming }], {}), { kind: "nothing", why: "none-written" }],
  ["the only lesson cannot be read", 25, input([{ id: "a" }], {}), { kind: "nothing", why: "broken" }],
  ["an empty roadmap", 25, input([], {}), { kind: "nothing", why: "none-written" }],
  ["no roadmap", 25, input([], {}, {}, { roadmaps: [] }), { kind: "nothing", why: "none-written" }],
])("%s", (_, minutes, from, expected) => {
  const session = planSession(minutes, from);
  expect(session).toMatchObject(expected);
  // One plain sentence.
  expect(session.reason).toMatch(/^[A-Z][^.!?]*\.$/);
  expect(session.reason).not.toMatch(/streak|missed|behind|late|should|only \d/i);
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
      { id: "b", title: "B", isDone: false },
      { id: "a", title: "A", isDone: true },
    ],
    neededFirst: { id: "b", title: "B" },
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

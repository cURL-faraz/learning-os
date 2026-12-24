import { expect, test } from "vitest";
import type { Roadmap, RoadmapNode } from "@/content";
import { mapRoadmap } from "@/planner";
import { describeLayers } from "./describe";

const node = (id: string, rest: Partial<RoadmapNode> = {}): RoadmapNode => ({
  id,
  title: id,
  depth: "job-ready",
  minutes: 10,
  difficulty: 1,
  requires: [],
  ...rest,
});
const describeNodes = (nodes: RoadmapNode[], done: string[]) => {
  const roadmap: Roadmap = { id: "r", title: "R", layers: [{ id: "l", title: "L", nodes }] };
  const lessons = new Map(["a", "b"].map((id) => [id, { title: `Lesson ${id}`, timeBox: 10, steps: 5 }]));
  const place = { status: "done" as const, step: 0, lastStep: 4, exercisesLeft: 0, questionsLeft: 0, isAtStop: false, touchedAt: new Date(0) };
  const map = mapRoadmap(roadmap, { depth: "job-ready", lessons, progress: new Map(done.map((id) => [id, place])) });
  return describeLayers(map, new Map())[0];
};

test("a layer's count says what it counts", () => {
  expect(describeNodes([node("a", { lesson: "a" }), node("b", { lesson: "b" })], ["a"])?.progress).toBe("1 of 2 lessons done");
  expect(describeNodes([node("a", { lesson: "a" })], ["a"])?.progress).toBe("Done");
});

test("an unwritten node is coming next, and not where the learner is", () => {
  const layer = describeNodes([node("a", { lesson: "a" }), node("c"), node("d")], ["a"]);
  expect(layer?.nodes.map(({ marker, status }) => [marker, status])).toEqual([
    [null, "Done"],
    ["Coming next", "Not written yet"],
    [null, "Coming"],
  ]);
  const open = describeNodes([node("a", { lesson: "a" }), node("c")], []);
  expect(open?.nodes.map(({ marker }) => marker)).toEqual(["You are here", null]);
});

test("what an open node requires holds nothing back, so it only builds on it", () => {
  const nodes = [node("c"), node("a", { lesson: "a", requires: ["c"] }), node("b", { lesson: "b", requires: ["a"] })];
  expect(describeNodes(nodes, [])?.nodes.map(({ requiresLabel }) => requiresLabel)).toEqual(["Builds on", "Builds on", "Needs first"]);
});

test("a node with a lesson has the lesson's title, also where another node waits for it", () => {
  const nodes = [node("a", { lesson: "a" }), node("b", { lesson: "b", requires: ["a"] }), node("c", { requires: ["a"] }), node("d", { lesson: "gone" })];
  const shown = describeNodes(nodes, [])?.nodes ?? [];
  expect(shown.map(({ title, topic }) => [title, topic])).toEqual([["Lesson a", "a"], ["Lesson b", "b"], ["c", null], ["d", null]]);
  expect(shown[1]).toMatchObject({ status: "After “Lesson a”", neededFirst: { title: "Lesson a" }, requires: [{ title: "Lesson a" }] });
});

test("a topic that only repeats the lesson's title is left out", () => {
  expect(describeNodes([node("a", { title: "Lesson a", lesson: "a" })], [])?.nodes[0]).toMatchObject({ title: "Lesson a", topic: null });
});

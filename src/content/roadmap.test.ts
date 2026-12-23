import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseRoadmap } from "./index";

const file = "Roadmaps/sample.yaml";
const node = (id: string, requires: string[] = [], extra = "") =>
  `      - { id: ${id}, title: T, depth: deep, minutes: 5, difficulty: 1, requires: [${requires.join(", ")}]${extra} }\n`;
const roadmap = (...nodes: string[]) =>
  `id: sample\ntitle: Sample\nlayers:\n  - id: one\n    title: One\n    nodes:\n${nodes.join("")}`;
const report = (text: string) => parseRoadmap(text, file).problems.map(({ line, message }) => `${line} ${message}`);

test("the fixture roadmap is read, with layers and nodes in order", () => {
  const path = "Roadmaps/practice-path.yaml";
  const { value, problems } = parseRoadmap(readFileSync(`fixtures/vault/${path}`, "utf8"), path);
  expect(problems).toEqual([]);
  expect(value?.layers.map((layer) => layer.nodes.map(({ id }) => id))).toEqual([
    ["queues", "stacks"],
    ["ring-buffers"],
  ]);
  expect(value?.layers[0]?.nodes[0]).toEqual({
    id: "queues",
    title: "Queues",
    lesson: "how-queues-work",
    depth: "job-ready",
    minutes: 10,
    difficulty: 1,
    demand: 0.4,
    requires: [],
  });
});

test("ids and requirements are checked even next to other mistakes", () => {
  expect(report(roadmap(node("a"), node("a"), node("b", ["ghost"], ", demand: 2")))).toEqual([
    '8 The node id "a" is there twice.',
    '9 "demand" is too big.',
    '9 "b" requires "ghost", which is not a node here.',
  ]);
});

test("each loop of requirements is reported once", () => {
  expect(report(roadmap(node("a", ["c"]), node("b", ["a"]), node("c", ["b"]), node("d", ["d"]), node("e", ["a"])))).toEqual([
    "7 These nodes require each other: a → c → b → a.",
    "10 These nodes require each other: d → d.",
  ]);
});

test("an empty file is an error", () => {
  expect(parseRoadmap("", file)).toMatchObject({ value: undefined, problems: [{ line: 1 }] });
});

test("a long chain and thousands of loops are read without trouble", () => {
  const chain = Array.from({ length: 12_000 }, (_, index) => node(`n${index}`, index ? [`n${index - 1}`] : []));
  expect(report(roadmap(...chain.reverse()))).toEqual([]);
  const ids = Array.from({ length: 120 }, (_, index) => `n${index}`);
  expect(report(roadmap(...ids.map((id) => node(id, ids))))).toHaveLength(101);
});

test("one unreadable node does not make the others unknown", () => {
  expect(report(roadmap("      - loose text\n", node("a"), node("b", ["a", "hidden"])))).toEqual([
    "7 Entry 1 of \"nodes\" must be a set of fields.",
  ]);
});

test("the same field twice, or values nested without end, is one clear error", () => {
  expect(report("id: sample\nid: sample\ntitle: T")).toContainEqual('2 The field "id" is there twice.');
  for (const depth of [60, 20_000]) {
    expect(report(`id: ${"[".repeat(depth)}${"]".repeat(depth)}`)).toEqual([expect.stringContaining("nested too deeply")]);
  }
});

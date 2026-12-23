import { beforeEach, expect, test, vi } from "vitest";
import { stubEnv } from "../../../tests/support/env";
import { writeVault, type VaultFiles } from "../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../tests/support/next-headers"));

beforeEach(() => {
  vi.resetModules();
});

const roadmap = (...lessons: string[]) =>
  JSON.stringify({
    id: "r",
    title: "R",
    layers: [
      {
        id: "l",
        title: "L",
        nodes: lessons.map((lesson) => ({ id: lesson, title: lesson, lesson, depth: "job-ready", minutes: 10, difficulty: 1 })),
      },
    ],
  });
const lesson = (id: string, header = "timeBox: 10") =>
  `---\nid: ${id}\ntitle: T\nsummary: S\n${header}\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\nText.\n`;

async function load(files: VaultFiles | undefined) {
  stubEnv({ VAULT_FOLDER: files && (await writeVault(files)) });
  const { getLearningState } = await import("./learning-state");
  return getLearningState("nobody");
}

test.each<[string, VaultFiles | undefined, string]>([
  ["no vault", undefined, "no-vault"],
  ["a vault without a roadmap", { "Lessons/a/lesson.md": lesson("a") }, "no-roadmap"],
  ["a roadmap with a mistake", { "Roadmaps/r.yaml": "id: r" }, "broken-roadmap"],
])("%s", async (_, files, kind) => {
  expect(await load(files)).toEqual({ kind });
});

test("a broken roadmap next to a good one is not hidden", async () => {
  const files = { "Roadmaps/r.yaml": roadmap("a"), "Lessons/a/lesson.md": lesson("a") };
  expect(await load(files)).toMatchObject({ input: { hasBrokenRoadmap: false } });
  vi.resetModules();
  // A missing lesson is a mistake too, but the roadmap can be read.
  expect(await load({ "Roadmaps/r.yaml": roadmap("a", "gone") })).toMatchObject({ input: { hasBrokenRoadmap: false } });
  vi.resetModules();
  expect(await load({ ...files, "Roadmaps/s.yaml": "id: s" })).toMatchObject({ input: { hasBrokenRoadmap: true } });
});

test("a broken or missing lesson does not take the others with it", async () => {
  const state = await load({
    "Roadmaps/r.yaml": roadmap("good", "bad", "missing"),
    "Lessons/good/lesson.md": lesson("good"),
    "Lessons/bad/lesson.md": lesson("bad", "timeBox: soon"),
  });
  if (state.kind !== "ready") throw new Error(state.kind);
  expect([...state.lessons.keys()]).toEqual(["good"]);
  const { mapRoadmap, planSession } = await import("@/planner");
  const [first] = state.input.roadmaps;
  const nodes = first && mapRoadmap(first, state.input).layers[0]?.nodes;
  expect(nodes?.map((node) => node.state)).toEqual(["next", "broken", "broken"]);
  expect(planSession(25, state.input)).toMatchObject({ lessonId: "good" });
});

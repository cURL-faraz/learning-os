import { beforeAll, beforeEach, expect, test } from "vitest";
import type { Lesson, Part } from "@/content";
import { getDb, learner } from "@/db";
import { stubEnv } from "../../tests/support/env";
import {
  chooseDepth,
  chooseTime,
  getChoices,
  getLessonProgress,
  getProgress,
  getStudyMinutes,
  localDay,
  recordAnswer,
  recordAttempt,
  recordSolutionOpened,
  recordStep,
  recordStudyTime,
  stepOf,
} from "./index";

let me = "";
let count = 0;

beforeAll(async () => {
  stubEnv();
  await getDb();
});

beforeEach(async () => {
  stubEnv();
  me = `learner-${++count}`;
  await (await getDb()).insert(learner).values({ id: me, name: "Learner", email: `${me}@example.test` });
});

const exercise = (id: string): Part => ({
  kind: "exercise",
  exercise: { id, title: id, prompt: "p", starter: "", tests: [{ name: "t", code: "c" }], hints: [], solution: "s" },
});
const single: Part = {
  kind: "question",
  question: { id: "one", kind: "single", prompt: "p", options: ["A", "B"], answer: "B", explanation: "e", nodes: [] },
};
const multiple: Part = {
  kind: "question",
  question: { id: "many", kind: "multiple", prompt: "p", options: ["A", "B", "C"], answer: ["A", "B"], explanation: "e", nodes: [] },
};
const short: Part = {
  kind: "question",
  question: { id: "why", kind: "short", prompt: "p", answer: "model", explanation: "e", nodes: [] },
};

function lesson(titles: string[], core: Part[] = [], id = "l"): Lesson {
  const steps = titles.map((title, index) => ({
    title,
    core: index === titles.length - 1 ? core : [],
    underTheHood: null,
    sources: [],
  }));
  return { id, title: id, summary: "s", timeBox: 10, difficulty: 1, outcome: "o", sources: [], steps };
}

const status = async (id = "l") => (await getProgress(me)).get(id)?.status;

test("a lesson is new, then started, then done at its last step", async () => {
  const plain = lesson(["a", "b", "c"]);
  expect(await getLessonProgress(me, plain)).toMatchObject({ status: "new", step: 0 });
  expect(await status()).toBeUndefined();
  await recordStep(me, plain, 1);
  expect(await getLessonProgress(me, plain)).toMatchObject({ status: "started", step: 1 });
  expect(await recordStep(me, plain, 2)).toMatchObject({ status: "done" });
  expect(await status()).toBe("done");
});

test("going back saves the earlier step, and a done lesson stays done", async () => {
  const plain = lesson(["a", "b", "c"]);
  await recordStep(me, plain, 1);
  expect(await recordStep(me, plain, 0)).toMatchObject({ status: "started", step: 0 });
  await recordStep(me, plain, 2);
  expect(await recordStep(me, plain, 1)).toMatchObject({ status: "done", step: 1 });
});

test("a done lesson that was left at its end opens at the beginning", async () => {
  const plain = lesson(["a", "b"]);
  await recordStep(me, plain, 1);
  expect((await getLessonProgress(me, plain)).step).toBe(0);
});

test("every exercise needs a passing attempt or an opened solution, in any order", async () => {
  const hard = lesson(["a", "b"], [exercise("x"), exercise("y")]);
  expect(await recordStep(me, hard, 1)).toMatchObject({ status: "started" });
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 5 });
  expect(await recordAttempt(me, hard, "x", { passed: true, durationMs: 5 })).toMatchObject({ status: "started" });
  const done = await recordSolutionOpened(me, hard, "y");
  expect(done.status).toBe("done");
  expect([...done.exercises]).toEqual([
    ["x", { passed: true, solutionOpened: false }],
    ["y", { passed: false, solutionOpened: true }],
  ]);
});

test("solving the exercise first does not finish a lesson before its last step", async () => {
  const hard = lesson(["a", "b"], [exercise("x")]);
  expect(await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 })).toMatchObject({ status: "started", step: 0 });
  expect(await recordStep(me, hard, 1)).toMatchObject({ status: "done" });
});

test("a solution opened only after passing does not count as help", async () => {
  const hard = lesson(["a"], [exercise("x"), exercise("y")]);
  await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 });
  await recordSolutionOpened(me, hard, "x");
  await recordSolutionOpened(me, hard, "y");
  await recordAttempt(me, hard, "y", { passed: true, durationMs: 1 });
  const { exercises } = await recordSolutionOpened(me, hard, "y");
  expect(exercises.get("x")).toEqual({ passed: true, solutionOpened: false });
  expect(exercises.get("y")).toEqual({ passed: true, solutionOpened: true });
});

test("events that arrive together lose nothing", async () => {
  const hard = lesson(["a", "b"], [exercise("x"), exercise("y")]);
  await Promise.all([
    recordStep(me, hard, 1),
    recordAttempt(me, hard, "x", { passed: true, durationMs: 1 }),
    recordSolutionOpened(me, hard, "y"),
  ]);
  expect(await status()).toBe("done");
});

test("an exercise removed from the lesson no longer holds it back", async () => {
  await recordStep(me, lesson(["a", "b"], [exercise("x")]), 1);
  expect(await recordStep(me, lesson(["a", "b"]), 0)).toMatchObject({ status: "done" });
});

test.each([
  ["unchanged", ["a", "b", "c", "d"], 2],
  ["a step added before", ["a", "new", "b", "c", "d"], 3],
  ["a step removed before", ["a", "c", "d"], 1],
  ["this step renamed", ["a", "b", "see", "d"], 2],
  ["this step renamed and one added before", ["new", "a", "b", "see", "d"], 3],
  ["this step removed", ["a", "b", "d"], 2],
  ["this step and all after it removed", ["a", "b"], 1],
  ["steps reordered", ["c", "a", "b", "d"], 0],
  ["everything rewritten", ["p", "q", "r", "s"], 2],
  ["everything rewritten and shorter", ["p"], 0],
  ["another step with the same title before", ["c", "a", "b", "c", "d"], 3],
])("a saved place survives an edit: %s", async (_, titles, step) => {
  await recordStep(me, lesson(["a", "b", "c", "d"]), 2);
  const edited = lesson(titles);
  expect((await getLessonProgress(me, edited)).step).toBe(step);
  const record = (await getProgress(me)).get("l");
  expect(record && stepOf(edited, record)).toBe(step);
});

test("answers are kept and judged, and never hold a lesson back", async () => {
  const quiz = lesson(["a"], [single, multiple, short]);
  expect(await recordAnswer(me, quiz, { questionId: "one", response: ["A"] })).toBe("not-yet");
  expect(await recordAnswer(me, quiz, { questionId: "one", response: ["B"] })).toBe("got-it");
  expect(await recordAnswer(me, quiz, { questionId: "many", response: ["B", "A"] })).toBe("got-it");
  expect(await recordAnswer(me, quiz, { questionId: "many", response: ["A"] })).toBe("not-yet");
  expect(await recordAnswer(me, quiz, { questionId: "why", response: ["mine"], selfRating: "partly" })).toBe("partly");
  const { answers } = await getLessonProgress(me, quiz);
  expect(answers.get("one")).toEqual({ response: ["B"], result: "got-it" });
  expect(answers.get("why")).toEqual({ response: ["mine"], result: "partly" });
  expect(await recordStep(me, quiz, 0)).toMatchObject({ status: "done" });
});

test("what is not in the lesson is refused and leaves no trace", async () => {
  const plain = lesson(["a"], [short]);
  await expect(recordStep(me, plain, 1)).rejects.toThrow("no step 1");
  await expect(recordStep(me, plain, -1)).rejects.toThrow();
  await expect(recordAttempt(me, plain, "x", { passed: true, durationMs: 1 })).rejects.toThrow('no exercise "x"');
  await expect(recordSolutionOpened(me, plain, "x")).rejects.toThrow('no exercise "x"');
  await expect(recordAnswer(me, plain, { questionId: "z", response: [] })).rejects.toThrow('no question "z"');
  await expect(recordAnswer(me, plain, { questionId: "why", response: ["mine"] })).rejects.toThrow("rating");
  expect(await getProgress(me)).toEqual(new Map());
});

test("study time adds up per day", async () => {
  await recordStudyTime(me, "l", "2026-03-01", 50);
  await recordStudyTime(me, "l", "2026-03-01", 40);
  await recordStudyTime(me, "m", "2026-03-01", 60);
  await recordStudyTime(me, "l", "2026-03-02", 600);
  expect(await getStudyMinutes(me, "2026-03-01")).toBe(3);
  expect(await getStudyMinutes(me, "2026-03-02")).toBe(10);
  expect(await getStudyMinutes(me, "2026-03-03")).toBe(0);
  await expect(recordStudyTime(me, "l", "2026-03-01", -5)).rejects.toThrow();
});

test("the time choice holds for its day, the depth for good", async () => {
  expect(await getChoices(me, "2026-03-01")).toEqual({ minutes: null, depth: "job-ready" });
  await chooseTime(me, "2026-03-01", 25);
  await chooseDepth(me, "deep");
  expect(await getChoices(me, "2026-03-01")).toEqual({ minutes: 25, depth: "deep" });
  await chooseTime(me, "2026-03-01", 50);
  expect(await getChoices(me, "2026-03-01")).toEqual({ minutes: 50, depth: "deep" });
  expect(await getChoices(me, "2026-03-02")).toEqual({ minutes: null, depth: "deep" });
});

test.each([
  ["Pacific/Auckland", "2026-03-02"],
  ["America/New_York", "2026-03-01"],
  ["not/a-zone", "2026-03-01"],
  [undefined, "2026-03-01"],
])("the day in %s", (zone, day) => {
  expect(localDay(new Date("2026-03-01T20:00:00Z"), zone)).toBe(day);
});

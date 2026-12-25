import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Results } from "@/attempts";
import type { Lesson, Part } from "@/content";
import type { LearnerDay } from "@/days";
import { exerciseAttempt, getDb, learner, lessonProgress, openedSolution, questionAnswer, skippedExercise } from "@/db";
import { saveMarks } from "@/marks";
import { planSession } from "@/planner";
import { stubEnv } from "../../tests/support/env";
import {
  chooseDepth,
  chooseTime,
  getAnswerHistory,
  getAttempts,
  getChoices,
  getLessonProgress,
  getProgress,
  getReview,
  getSchedules,
  recordAnswer,
  recordAttempt,
  recordSkip,
  recordSolutionOpened,
  recordStep as recordStepAt,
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
const single = {
  kind: "question",
  question: { id: "one", kind: "single", prompt: "p", options: ["A", "B"], answer: "B", explanation: "e", nodes: [] },
} satisfies Part;
const multiple = {
  kind: "question",
  question: { id: "many", kind: "multiple", prompt: "p", options: ["A", "B", "C"], answer: ["A", "B"], explanation: "e", nodes: [] },
} satisfies Part;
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

const record = async (now: Lesson) => (await getProgress(me, [now])).get(now.id);
const status = async (id = "l") => (await getProgress(me, [])).get(id)?.status;
/** Answers a question, and says how it went. */
const answer = async (now: Lesson, questionId: string, response: string[], selfRating?: "got-it" | "partly" | "not-yet") =>
  (await recordAnswer(me, now, { questionId, response, ...(selfRating && { selfRating }) })).questions.get(questionId)?.answer?.result;
/** What is left to review, by id. */
const toReview = async (...lessons: Lesson[]) =>
  (await getReview(me, lessons, thisDay())).items.map((item) => (item.kind === "question" ? item.question.id : item.exercise.id));
const utc = (today: string): LearnerDay => ({ today, timeZone: undefined });
const thisDay = () => utc(new Date().toISOString().slice(0, 10));
/** The learner is at this step of the lesson as it is now. */
const recordStep = (learnerId: string, now: Lesson, index: number, isSeen = true) =>
  recordStepAt(learnerId, now, { index, title: now.steps[index]?.title ?? "", isSeen });
const unstorable = "Zero \0 and half \uD83D.";

test("typed words that the database cannot hold as they are are saved without those characters", async () => {
  const now = lesson(["a"], [short]);
  const { questions } = await recordAnswer(me, now, { questionId: "why", response: [unstorable], selfRating: "partly" });
  expect(questions.get("why")?.answer).toEqual({ response: ["Zero \uFFFD and half \uFFFD."], result: "partly" });
});

const withExercises = (titles: string[], exercises: Record<number, string>): Lesson => {
  const plain = lesson(titles);
  return {
    ...plain,
    steps: plain.steps.map((step, index) => ({ ...step, core: index in exercises ? [exercise(exercises[index] ?? "")] : [] })),
  };
};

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
  expect(await recordStep(me, plain, 1)).toMatchObject({ status: "done", step: 0 });
});

test("a done lesson opens at the beginning", async () => {
  const plain = lesson(["a", "b"]);
  await recordStep(me, plain, 1);
  expect((await getLessonProgress(me, plain)).step).toBe(0);
});

test("every exercise has to pass or be skipped, in any order", async () => {
  const hard = lesson(["a", "b"], [exercise("x"), exercise("y")]);
  expect(await recordStep(me, hard, 1)).toMatchObject({ status: "started" });
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 5 });
  expect(await recordAttempt(me, hard, "x", { passed: true, durationMs: 5 })).toMatchObject({ status: "started" });
  const done = await recordSkip(me, hard, "y");
  expect(done.status).toBe("done");
  expect([...done.exercises]).toEqual([
    ["x", { state: "passed", solutionOpened: false, isToReview: false }],
    ["y", { state: "skipped", solutionOpened: false, isToReview: true }],
  ]);
});

test("failing tests, an opened solution and every question answered do not make a lesson done", async () => {
  const hard = lesson(["a"], [exercise("x"), single]);
  await recordStep(me, hard, 0);
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1 });
  await recordSolutionOpened(me, hard, "x");
  expect(await recordAnswer(me, hard, { questionId: "one", response: ["B"] })).toMatchObject({
    status: "started",
    exercisesLeft: 1,
    questionsLeft: 0,
  });
  expect(await recordSkip(me, hard, "x")).toMatchObject({ status: "done" });
});

test("a lesson is done once each question has an answer, also a wrong one", async () => {
  const quiz = lesson(["a"], [single, multiple, short]);
  expect(await recordStep(me, quiz, 0)).toMatchObject({ status: "started", questionsLeft: 3 });
  await answer(quiz, "one", ["A"]);
  await answer(quiz, "many", ["C"]);
  expect(await record(quiz)).toMatchObject({ status: "started", questionsLeft: 1 });
  expect(await recordAnswer(me, quiz, { questionId: "why", response: ["mine"], selfRating: "not-yet" })).toMatchObject({ status: "done" });
});

test("a lesson that was done before the rule changed stays done, whatever is left in it", async () => {
  const hard = lesson(["a", "b"], [exercise("x"), single]);
  const db = await getDb();
  const doneAt = new Date("2026-01-01T00:00:00Z");
  await db.insert(lessonProgress).values({ learnerId: me, lessonId: "l", trail: ["a", "b"], endTrail: ["a", "b"], doneAt });
  await db.insert(openedSolution).values({ learnerId: me, exerciseId: "x", lessonId: "l", beforePassing: true });
  expect(await record(hard)).toMatchObject({ status: "done", step: 0, exercisesLeft: 0, questionsLeft: 0 });
  await recordStep(me, hard, 1);
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1 });
  expect(await recordAnswer(me, hard, { questionId: "one", response: ["A"] })).toMatchObject({ status: "done" });
  const rows = await db.select().from(lessonProgress).where(eq(lessonProgress.learnerId, me));
  expect(rows).toMatchObject([{ doneAt }]);
});

test("passing undoes a skip, and skipping never undoes a pass", async () => {
  const hard = lesson(["a"], [exercise("x"), exercise("y")]);
  await recordSkip(me, hard, "x");
  await recordSkip(me, hard, "x");
  const passed = { state: "passed", solutionOpened: false, isToReview: false };
  expect((await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 })).exercises.get("x")).toEqual(passed);
  await recordAttempt(me, hard, "y", { passed: true, durationMs: 1 });
  expect((await recordSkip(me, hard, "y")).exercises.get("y")).toEqual(passed);
  const rows = await (await getDb()).select().from(skippedExercise).where(eq(skippedExercise.learnerId, me));
  expect(rows.map(({ exerciseId }) => exerciseId)).toEqual(["x"]);
});

test("to review are the questions without Got it, and the exercises skipped or opened and not passed", async () => {
  const quiz = lesson(["a"], [single, multiple, short]);
  const hard = { ...withExercises(["a", "b", "c", "d"], { 0: "failed", 1: "opened", 2: "skipped", 3: "passed" }), id: "m" };
  expect(await toReview(quiz, hard)).toEqual([]);
  await answer(quiz, "one", ["A"]);
  await answer(quiz, "many", ["A", "B"]);
  await answer(quiz, "why", ["mine"], "partly");
  await recordAttempt(me, hard, "failed", { passed: false, durationMs: 1 });
  await recordSolutionOpened(me, hard, "opened");
  await recordSkip(me, hard, "skipped");
  await recordAttempt(me, hard, "passed", { passed: true, durationMs: 1 });
  await recordSolutionOpened(me, hard, "passed");
  expect(await toReview(quiz, hard)).toEqual(["one", "why", "opened", "skipped"]);
  expect((await getReview(me, [hard], thisDay())).items).toMatchObject([
    { kind: "exercise", step: 1, wasSkipped: false },
    { kind: "exercise", step: 2, wasSkipped: true },
  ]);

  await answer(quiz, "one", ["B"]);
  await answer(quiz, "why", ["better"], "got-it");
  for (const id of ["opened", "skipped"]) await recordAttempt(me, hard, id, { passed: true, durationMs: 1 });
  expect(await toReview(quiz, hard)).toEqual([]);
  // Only the latest answer counts.
  await answer(quiz, "one", ["A"]);
  expect(await toReview(quiz, hard)).toEqual(["one"]);
});

/** An answer from some day in the past, straight in the database. */
const answered = async (questionId: string, at: string, result: "got-it" | "partly" | "not-yet" = "got-it", response: unknown = ["mine"]) => {
  await (await getDb()).insert(questionAnswer).values({ learnerId: me, lessonId: "l", questionId, nodeIds: [], response, result, answeredAt: new Date(at) });
};
const why = (id: string): Part => ({ kind: "question", question: { id, kind: "short", prompt: "p", answer: "model", explanation: "e", nodes: [] } });

test("a question that was Got it comes back on its day, and says it is there because it is due", async () => {
  const quiz = lesson(["a"], [why("q")]);
  await answered("q", "2026-03-01T12:00:00Z");
  expect(await getReview(me, [quiz], utc("2026-03-02"))).toEqual({ items: [], nextDue: "2026-03-03", reviewedToday: [] });
  expect(await getReview(me, [quiz], utc("2026-03-03"))).toMatchObject({ items: [{ kind: "question", question: { id: "q" }, why: "due" }], nextDue: null });
  // Where it is a day later already.
  expect((await getReview(me, [quiz], { today: "2026-03-03", timeZone: "Pacific/Kiritimati" })).items).toEqual([]);
  // Got it today is not due today; not Got it stays, whatever its day.
  await answer(quiz, "q", ["mine"], "got-it");
  expect(await toReview(quiz)).toEqual([]);
  await answer(quiz, "q", ["mine"], "partly");
  expect((await getReview(me, [quiz], thisDay())).items).toMatchObject([{ why: "not-got-it" }]);
});

test("first what was not Got it, then what is most likely forgotten, then exercises", async () => {
  const quiz = lesson(["a", "b"], [why("fresher"), why("missed"), why("older"), why("later"), exercise("task")]);
  await answered("fresher", "2026-03-20T12:00:00Z");
  await answered("missed", "2026-03-24T12:00:00Z", "not-yet");
  await answered("older", "2026-03-01T12:00:00Z");
  for (const day of ["2026-03-01", "2026-03-03", "2026-03-20"]) await answered("later", `${day}T12:00:00Z`);
  await recordSkip(me, quiz, "task");
  const { items, nextDue } = await getReview(me, [quiz], utc("2026-03-25"));
  expect(items.map((item) => (item.kind === "question" ? item.question.id : item.exercise.id))).toEqual(["missed", "older", "fresher", "task"]);
  expect(nextDue).toMatch(/^2026-0[4-9]/);
});

test("a question from a quiz follows the same rules as one of a lesson, and stands in the same order", async () => {
  const about = lesson(["a"], [why("older")]);
  const asked = (id: string, isToReview = false) => ({ lesson: about, question: { id, kind: "short" as const, prompt: "p", answer: "model", explanation: "e", nodes: [] }, isToReview });
  await answered("older", "2026-03-01T12:00:00Z");
  await answered("2026-03-10-1", "2026-03-10T12:00:00Z");
  await answered("2026-03-10-2", "2026-03-10T12:00:00Z", "not-yet");
  await answered("2026-03-10-3", "2026-03-10T12:00:00Z", "not-yet");
  await answered("2026-03-10-3", "2026-03-25T12:00:00Z", "partly");
  const review = await getReview(me, [about], utc("2026-03-25"), [asked("2026-03-10-1"), asked("2026-03-10-2", true), asked("2026-03-10-3", true), asked("2026-03-10-4")]);
  expect(review.items.map((item) => item.kind === "question" && [item.question.id, item.why, item.isFromQuiz, item.isAnsweredToday])).toEqual([
    ["2026-03-10-2", "not-got-it", true, false],
    ["older", "due", false, false],
    ["2026-03-10-1", "due", true, false],
    ["2026-03-10-3", "not-got-it", true, true],
  ]);
  expect(review.reviewedToday).toEqual(["short"]);
  expect((await getReview(me, [], utc("2026-03-11"), [asked("2026-03-10-1")])).nextDue).toBe("2026-03-12");
});

test("what was compared today stands last like what was answered today, counts for the portion, and comes back tomorrow at the earliest", async () => {
  const quiz = lesson(["a"], ["missed", "held", "older"].map(why));
  const compare = async (questionId: string, result: "got-it" | "not-yet") =>
    (await getDb()).insert(questionAnswer).values({ learnerId: me, lessonId: "l", questionId, nodeIds: [], response: ["mine"], result, answeredAt: new Date("2026-03-01T12:00:00Z"), comparedAt: new Date("2026-03-09T12:00:00Z") });
  await compare("missed", "not-yet");
  await compare("held", "got-it");
  await answered("older", "2026-03-01T12:00:00Z");
  const shown = async (day: string) => (await getReview(me, [quiz], utc(day))).items.map((item) => item.kind === "question" && [item.question.id, item.isAnsweredToday]);
  expect(await shown("2026-03-09")).toEqual([["older", false], ["missed", true]]);
  expect(await getReview(me, [quiz], utc("2026-03-09"))).toMatchObject({ nextDue: "2026-03-10", reviewedToday: ["short", "short"] });
  expect((await shown("2026-03-10")).map((one) => one && one[1])).toEqual([false, false, false]);
});

test("a due question whose lesson is gone or was edited breaks nothing", async () => {
  await answered("gone", "2026-03-01T12:00:00Z");
  await answered("one", "2026-03-01T12:00:00Z", "got-it", ["an option that is gone"]);
  await answered("many", "2026-03-01T12:00:00Z", "got-it", { not: "an answer" });
  const { items, nextDue } = await getReview(me, [lesson(["a"], [single, multiple])], utc("2026-04-01"));
  // They were right, so they come back when due, as they are now.
  expect(items).toMatchObject([{ question: { id: "one" }, why: "due" }, { question: { id: "many" }, why: "due" }]);
  expect(nextDue).toBeNull();
  expect(await getReview(me, [], utc("2026-04-01"))).toEqual({ items: [], nextDue: null, reviewedToday: [] });
  // The schedule itself knows every question that was ever answered, in a lesson or not.
  expect([...(await getSchedules(me, utc("2026-04-01"))).keys()].sort()).toEqual(["gone", "many", "one"]);
  expect([...(await getSchedules(me, utc("2026-04-01"), ["one", "never"])).keys()]).toEqual(["one"]);
});

test("some thousand answers are read with one query", async () => {
  const db = await getDb();
  await db.insert(questionAnswer).values(
    Array.from({ length: 3000 }, (_, index) => ({ learnerId: me, lessonId: "l", questionId: `q${index % 300}`, nodeIds: [], response: ["mine"], result: "got-it" as const, answeredAt: new Date(Date.UTC(2026, 0, 1, index)) })),
  );
  const select = vi.spyOn(db, "select");
  const start = performance.now();
  expect((await getSchedules(me, utc("2028-06-01"))).size).toBe(300);
  // It takes about 30, most of it in the database. The rest is room for a busy machine.
  expect(performance.now() - start).toBeLessThan(1000);
  expect(select).toHaveBeenCalledTimes(1);
});

test("of two answers at once, the one saved last is the latest", async () => {
  const quiz = lesson(["a"], [single]);
  await Promise.all(["A", "B", "A", "B"].map((option) => answer(quiz, "one", [option])));
  expect((await getLessonProgress(me, quiz)).questions.get("one")?.answer).toEqual({ response: ["B"], result: "got-it" });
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
  expect(exercises.get("x")).toEqual({ state: "passed", solutionOpened: false, isToReview: false });
  expect(exercises.get("y")).toEqual({ state: "passed", solutionOpened: true, isToReview: false });
});

test("events that arrive together lose nothing", async () => {
  const hard = lesson(["a", "b"], [exercise("x"), exercise("y")]);
  await Promise.all([
    recordStep(me, hard, 1),
    recordAttempt(me, hard, "x", { passed: true, durationMs: 1 }),
    recordSkip(me, hard, "y"),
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
])("a saved place survives an edit: %s", async (_, titles, step) => {
  await recordStep(me, lesson(["a", "b", "c", "d"]), 2);
  const edited = lesson(titles);
  expect((await getLessonProgress(me, edited)).step).toBe(step);
  expect(await record(edited)).toMatchObject({ step, lastStep: titles.length - 1, exercisesLeft: 0 });
});

test.each([
  ["a step added before it", ["new", "a", "b", "c", "d"], 3],
  ["a step removed before it", ["a", "c", "d"], 1],
  ["the step itself removed", ["a", "b", "d", "e"], 2],
])("a step saved from a lesson that was open during an edit: %s", async (_, titles, step) => {
  const now = lesson(titles);
  await recordStepAt(me, now, { index: 2, title: "c", isSeen: true });
  expect(await record(now)).toMatchObject({ status: "started", step });
});

test("a lesson that got shorter while it was open saves its last step, and is not done by that", async () => {
  const now = lesson(["a", "b"]);
  expect(await recordStepAt(me, now, { index: 4, title: "e", isSeen: true })).toMatchObject({ status: "started", step: 1 });
  expect(await recordStep(me, now, 1)).toMatchObject({ status: "done" });
});

test("a renamed step that is saved from an open lesson never moves the place back", async () => {
  await recordStep(me, lesson(["a", "b", "c", "d"]), 1);
  const now = lesson(["n1", "n2", "a", "b", "C", "d"]);
  expect(await recordStepAt(me, now, { index: 2, title: "c", isSeen: true })).toMatchObject({ step: 3 });
  // Going back to a step that is still there does.
  expect(await recordStepAt(me, now, { index: 0, title: "a", isSeen: true })).toMatchObject({ step: 2 });
});

test("a last step that is only the next place is not the end, whatever happens after", async () => {
  const hard = withExercises(["a", "b"], { 0: "x" });
  await recordStep(me, hard, 0);
  expect(await recordStep(me, hard, 1, false)).toMatchObject({ status: "started", step: 1, exercisesLeft: 0 });
  expect(await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 })).toMatchObject({ status: "started", step: 1 });
  expect(await recordStep(me, hard, 1)).toMatchObject({ status: "done" });
});

test("part sessions in a row go through the whole lesson", async () => {
  const long = { ...lesson(["a", "b", "c", "d"]), timeBox: 80 };
  const node = { id: "n", title: "N", lesson: long.id, depth: "job-ready" as const, minutes: 80, difficulty: 1, requires: [] };
  const played: unknown[] = [];
  while (played.length < 5) {
    const session = planSession(10, {
      roadmaps: [{ id: "r", title: "R", layers: [{ id: "l", title: "L", nodes: [node] }] }],
      hasBrokenRoadmap: false,
      depth: "job-ready",
      lessons: new Map([[long.id, { title: long.title, timeBox: long.timeBox, steps: long.steps.length }]]),
      progress: await getProgress(me, [long]),
    });
    if (session.kind === "nothing") break;
    const { from, to } = session.steps;
    for (let step = from; step <= to; step++) await recordStep(me, long, step - 1);
    if (session.isPart) await recordStep(me, long, to, false);
    played.push([from, to, session.isPart, await status()]);
  }
  expect(played).toEqual([
    [1, 1, true, "started"],
    [2, 2, true, "started"],
    [3, 3, true, "started"],
    [4, 4, false, "done"],
  ]);
});

test("a lesson finished by its last exercise opens at the beginning", async () => {
  const hard = withExercises(["a", "b", "c"], { 1: "x" });
  await recordStep(me, hard, 2);
  await recordStep(me, hard, 1);
  expect(await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 })).toMatchObject({ status: "done", step: 0 });
  expect(await record(hard)).toMatchObject({ status: "done", step: 0 });
});

test("when only exercises are left, the place is the first unfinished one", async () => {
  const hard = withExercises(["a", "b", "c", "d", "e"], { 1: "x", 3: "y" });
  await recordStep(me, hard, 2);
  expect(await record(hard)).toMatchObject({ step: 2, lastStep: 4, exercisesLeft: 0 });
  expect(await recordStep(me, hard, 4)).toMatchObject({ status: "started", step: 1, lastStep: 3, exercisesLeft: 2 });
  expect(await record(hard)).toMatchObject({ status: "started", step: 1, lastStep: 3, exercisesLeft: 2 });
  await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 });
  expect(await record(hard)).toMatchObject({ step: 3, lastStep: 3, exercisesLeft: 1 });
  expect(await getLessonProgress(me, hard)).toMatchObject({ step: 3, lastStep: 3, exercisesLeft: 1 });
  // An opened solution leaves it to do.
  expect(await recordSolutionOpened(me, hard, "y")).toMatchObject({ status: "started", step: 3, exercisesLeft: 1 });
  expect(await recordSkip(me, hard, "y")).toMatchObject({ status: "done", step: 0, exercisesLeft: 0 });
});

test("when only questions are left, the place is the first one without an answer", async () => {
  const plain = withExercises(["a", "b", "c", "d"], { 0: "x" });
  const steps = plain.steps.map((step, index) => ({ ...step, core: index === 1 ? [single] : index === 2 ? [multiple, short] : step.core }));
  const quiz = { ...plain, steps };
  await answer(quiz, "many", ["A"]);
  // Steps come first while there are some to see.
  expect(await record(quiz)).toMatchObject({ step: 0, lastStep: 3, exercisesLeft: 0, questionsLeft: 0 });
  await recordStep(me, quiz, 3);
  expect(await record(quiz)).toMatchObject({ step: 0, lastStep: 2, exercisesLeft: 1, questionsLeft: 2 });
  await recordAttempt(me, quiz, "x", { passed: true, durationMs: 1 });
  expect(await record(quiz)).toMatchObject({ step: 1, lastStep: 2, exercisesLeft: 0, questionsLeft: 2 });
  await answer(quiz, "one", ["A"]);
  expect(await record(quiz)).toMatchObject({ status: "started", step: 2, lastStep: 2, questionsLeft: 1 });
  expect(await getLessonProgress(me, quiz)).toMatchObject({ step: 2, lastStep: 2, questionsLeft: 1 });
  await answer(quiz, "why", ["mine"], "partly");
  expect(await record(quiz)).toMatchObject({ status: "done", step: 0, questionsLeft: 0 });
});

test("steps added after the end was reached still have to be seen", async () => {
  await recordStep(me, withExercises(["a", "b", "c"], { 1: "x" }), 2);
  const longer = withExercises(["a", "b", "c", "d", "e"], { 1: "x" });
  expect(await record(longer)).toMatchObject({ step: 2, lastStep: 4, exercisesLeft: 0 });
  expect(await recordAttempt(me, longer, "x", { passed: true, durationMs: 1 })).toMatchObject({ status: "started", step: 2 });
  expect(await recordStep(me, longer, 4)).toMatchObject({ status: "done" });
});

test("a step added in the middle does not take the reached end away", async () => {
  await recordStep(me, withExercises(["a", "b", "c"], { 1: "x" }), 2);
  const now = withExercises(["a", "new", "b", "c"], { 2: "x" });
  expect(await recordAttempt(me, now, "x", { passed: true, durationMs: 1 })).toMatchObject({ status: "done" });
});

test("a lesson that cannot be read keeps its status", async () => {
  await recordStep(me, lesson(["a", "b"]), 1);
  await recordStep(me, lesson(["a", "b"], [], "m"), 0);
  const records = await getProgress(me, []);
  expect([records.get("l")?.status, records.get("m")?.status]).toEqual(["done", "started"]);
});

test("answers are kept and judged", async () => {
  const quiz = lesson(["a"], [single, multiple, short]);
  expect(await answer(quiz, "one", ["A"])).toBe("not-yet");
  expect(await answer(quiz, "one", ["B"])).toBe("got-it");
  expect(await answer(quiz, "many", ["B", "A"])).toBe("got-it");
  expect(await answer(quiz, "many", ["A"])).toBe("not-yet");
  expect(await answer(quiz, "why", ["mine"], "partly")).toBe("partly");
  const { questions } = await getLessonProgress(me, quiz);
  expect(questions.get("one")?.answer).toEqual({ response: ["B"], result: "got-it" });
  expect(questions.get("why")?.answer).toEqual({ response: ["mine"], result: "partly" });
});

test("an answer keeps the nodes it gives evidence for", async () => {
  const quiz = lesson(["a"], [{ kind: "question", question: { ...single.question, nodes: ["n-one", "n-two"] } }]);
  await recordAnswer(me, quiz, { questionId: "one", response: ["B"] });
  const rows = await (await getDb()).select().from(questionAnswer).where(eq(questionAnswer.learnerId, me));
  expect(rows).toMatchObject([{ questionId: "one", nodeIds: ["n-one", "n-two"] }]);
});

test.each([
  ["an option that is not there", "one", ["Z"]],
  ["two options where one is asked for", "one", ["A", "B"]],
  ["no option", "one", []],
  ["one good option and one that is not there", "many", ["A", "Z"]],
  ["the same option twice", "many", ["A", "A"]],
  ["two texts", "why", ["mine", "yours"]],
  ["an empty text", "why", [" "]],
])("an answer with %s is refused", async (_, questionId, response) => {
  const quiz = lesson(["a"], [single, multiple, short]);
  await expect(recordAnswer(me, quiz, { questionId, response, selfRating: "got-it" })).rejects.toThrow("does not fit");
  expect(await status()).toBeUndefined();
});

test("a stored answer that no longer fits its question leaves it to do, and in Review unless it was right", async () => {
  const quiz = lesson(["a"], [single, multiple]);
  await answer(quiz, "one", ["A"]);
  await answer(quiz, "many", ["A", "B"]);
  const now = lesson(["a"], [
    { kind: "question", question: { ...single.question, options: ["B", "C"], answer: "C" } },
    { kind: "question", question: { ...multiple.question, options: ["B", "C"], answer: ["B"] } },
  ]);
  const { questions } = await recordStep(me, now, 0);
  expect([...questions]).toEqual([
    ["one", { state: "left", answer: null, isToReview: true }],
    ["many", { state: "left", answer: null, isToReview: false }],
  ]);
  expect(await record(now)).toMatchObject({ status: "started", questionsLeft: 2 });
  expect(await toReview(now)).toEqual(["one"]);
  await answer(now, "one", ["C"]);
  expect(await toReview(now)).toEqual([]);

  await (await getDb()).execute(sql`update question_answer set response = '{"not": "a list"}' where learner_id = ${me}`);
  expect([...(await getLessonProgress(me, quiz)).questions.values()].map(({ state }) => state)).toEqual(["left", "left"]);
});

test("a visit from Review never moves the place, and never changes which lesson was last worked on", async () => {
  const hard = withExercises(["a", "b", "c", "d"], { 1: "x" });
  const other = lesson(["a", "b"], [], "other");
  await recordStep(me, hard, 2);
  await recordStep(me, other, 0);
  const { touchedAt } = (await record(hard)) ?? {};
  const visit = { isVisit: true };
  for (const index of [1, 0, 3]) {
    const shown = { index, title: hard.steps[index]?.title ?? "", isSeen: index < 3 };
    expect(await recordStepAt(me, hard, shown, visit)).toMatchObject({ step: 2, savedStep: 2 });
  }
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1 }, visit);
  await recordSolutionOpened(me, hard, "x", visit);
  await recordSkip(me, hard, "x", visit);
  await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 }, visit);
  expect(await record(hard)).toMatchObject({ step: 2, touchedAt });
  const quiz = lesson(["a", "b"], [single], "other");
  const before = (await record(quiz))?.touchedAt;
  await recordAnswer(me, quiz, { questionId: "one", response: ["A"] }, visit);
  expect((await record(quiz))?.touchedAt).toEqual(before);
  // Outside a visit both count again.
  expect(await recordStep(me, hard, 1)).toMatchObject({ step: 1 });
  expect((await record(hard))?.touchedAt.getTime()).toBeGreaterThan(touchedAt?.getTime() ?? Infinity);
});

test("a visit can make a lesson done", async () => {
  const hard = withExercises(["a", "b"], { 0: "x" });
  await recordStep(me, hard, 1);
  const done = await recordAttempt(me, hard, "x", { passed: true, durationMs: 1 }, { isVisit: true });
  expect(done.status).toBe("done");
  expect((await record(hard))?.doneAt).toBeInstanceOf(Date);
});

test("a stored answer is judged again by the question as it is now", async () => {
  const quiz = lesson(["a"], [single, multiple, short]);
  await recordAnswer(me, quiz, { questionId: "one", response: ["B"] });
  await recordAnswer(me, quiz, { questionId: "many", response: ["A"] });
  await recordAnswer(me, quiz, { questionId: "why", response: ["mine"], selfRating: "partly" });
  const now = lesson(["a"], [
    { kind: "question", question: { ...single.question, answer: "A" } },
    { kind: "question", question: { ...multiple.question, answer: ["A"] } },
    short,
  ]);
  const { questions } = await getLessonProgress(me, now);
  expect([...questions].map(([id, { answer }]) => [id, answer?.result])).toEqual([["one", "not-yet"], ["many", "got-it"], ["why", "partly"]]);
});

const results = (message: string): Results => ({
  ending: "finished",
  tests: [{ name: "t", result: { passed: false, message, line: null } }],
  lastStarted: 0,
  problem: null,
});

test("attempts come back newest first, with their code and results", async () => {
  const hard = lesson(["a"], [exercise("x"), exercise("y")]);
  // One from before code was saved.
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1 });
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1, code: "a = 1", results: results("no") });
  await recordAttempt(me, hard, "y", { passed: true, durationMs: 1, code: "other" });
  const { attempts, hasMore } = await getAttempts(me, hard, "x");
  expect(hasMore).toBe(false);
  expect(attempts).toMatchObject([
    { passed: false, code: "a = 1", results: results("no") },
    { passed: false, code: null, results: null },
  ]);
  expect(attempts[0]?.attemptedAt).toBeInstanceOf(Date);
  expect(await getAttempts("somebody-else", hard, "x")).toEqual({ attempts: [], hasMore: false });
  await expect(getAttempts(me, hard, "gone")).rejects.toThrow('no exercise "gone"');
});

test("stored results that cannot be read are told apart from none", async () => {
  const hard = lesson(["a"], [exercise("x")]);
  await (await getDb()).insert(exerciseAttempt).values({ learnerId: me, lessonId: "l", exerciseId: "x", passed: true, durationMs: 1, code: "a", results: { from: "another version" } });
  expect((await getAttempts(me, hard, "x")).attempts).toMatchObject([{ passed: true, code: "a", results: "unreadable" }]);
});

test("an attempt that is sent twice is saved once", async () => {
  const hard = lesson(["a"], [exercise("x")]);
  const attempt = { id: crypto.randomUUID(), passed: true, durationMs: 1, code: "a" };
  await recordAttempt(me, hard, "x", attempt);
  expect((await recordAttempt(me, hard, "x", attempt)).exercises.get("x")?.state).toBe("passed");
  expect((await getAttempts(me, hard, "x")).attempts).toHaveLength(1);
});

test("code and messages with characters that the database refuses are saved", async () => {
  const hard = lesson(["a"], [exercise("x")]);
  await recordAttempt(me, hard, "x", { passed: false, durationMs: 1, code: "a = '\0'", results: results("got \0 and \ud800") });
  expect((await getAttempts(me, hard, "x")).attempts).toMatchObject([{ code: "a = '\uFFFD'", results: results("got \uFFFD and \uFFFD") }]);
});

test("only the latest attempts are given, and that there are more", async () => {
  const hard = lesson(["a"], [exercise("x")]);
  const row = (minute: number) => ({ learnerId: me, lessonId: "l", exerciseId: "x", passed: false, durationMs: 1, code: String(minute), attemptedAt: new Date(2030, 0, 1, 0, minute) });
  await (await getDb()).insert(exerciseAttempt).values(Array.from({ length: 51 }, (_, minute) => row(minute)));
  const { attempts, hasMore } = await getAttempts(me, hard, "x");
  expect([attempts.length, attempts[0]?.code, attempts.at(-1)?.code, hasMore]).toEqual([50, "50", "1", true]);
});

test("what is not in the lesson is refused and leaves no trace", async () => {
  const plain = lesson(["a"], [short]);
  await expect(recordAttempt(me, plain, "x", { passed: true, durationMs: 1 })).rejects.toThrow('no exercise "x"');
  await expect(recordSolutionOpened(me, plain, "x")).rejects.toThrow('no exercise "x"');
  await expect(recordSkip(me, plain, "x")).rejects.toThrow('no exercise "x"');
  await expect(recordAnswer(me, plain, { questionId: "z", response: [] })).rejects.toThrow('no question "z"');
  await expect(recordAnswer(me, plain, { questionId: "why", response: ["mine"] })).rejects.toThrow("rating");
  expect(await getProgress(me, [plain])).toEqual(new Map());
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

/** The steps of these lessons have no text, so the stop mark's step gets one. */
async function stopAt(at: Lesson, step: number): Promise<Lesson> {
  const quote = `The words of step ${step}, long enough to stand for themselves.`;
  const steps = at.steps.map((one, index) => (index === step ? { ...one, core: [{ kind: "text" as const, html: `<p>${quote}</p>\n` }, ...one.core] } : one));
  await saveMarks(me, at.id, { save: [{ id: randomUUID(), kind: "stop", stepTitle: at.steps[step]?.title ?? "", quote, before: "", after: "" }], remove: [] });
  return { ...at, steps };
}

test("the furthest step stays when the learner goes back, and follows its title", async () => {
  const plain = lesson(["a", "b", "c", "d", "e"]);
  expect(await getLessonProgress(me, plain)).toMatchObject({ furthestStep: 0 });
  await recordStep(me, plain, 3);
  expect(await recordStep(me, plain, 1)).toMatchObject({ savedStep: 1, furthestStep: 3 });
  expect(await getLessonProgress(me, lesson(["a", "new", "b", "c", "d", "e"]))).toMatchObject({ furthestStep: 4 });
  expect(await getLessonProgress(me, lesson(["a", "b", "c", "renamed", "e"]))).toMatchObject({ furthestStep: 3 });
  expect(await getLessonProgress(me, lesson(["a", "b"]))).toMatchObject({ furthestStep: 1 });
  expect(await recordStep(me, plain, 4)).toMatchObject({ furthestStep: 4 });
});

test("a step that was only named as the next one is not the furthest, and a visit keeps the furthest", async () => {
  const plain = lesson(["a", "b", "c", "d", "e"]);
  await recordStep(me, plain, 2);
  expect(await recordStepAt(me, plain, { index: 3, title: "d", isSeen: false })).toMatchObject({ savedStep: 3, furthestStep: 2 });
  expect(await recordStepAt(me, plain, { index: 0, title: "a", isSeen: true }, { isVisit: true })).toMatchObject({ savedStep: 3, furthestStep: 2 });
});

test("a lesson from before the furthest step was kept starts at its saved place", async () => {
  const plain = lesson(["a", "b", "c", "d"]);
  await (await getDb()).insert(lessonProgress).values({ learnerId: me, lessonId: "l", trail: ["a", "b", "c"] });
  expect(await getLessonProgress(me, plain)).toMatchObject({ savedStep: 2, furthestStep: 2 });
  expect(await recordStep(me, plain, 0)).toMatchObject({ savedStep: 0, furthestStep: 2 });
});

test("a lesson goes on at its stop mark, for the page and for Today", async () => {
  const plain = lesson(["a", "b", "c", "d", "e"]);
  await recordStep(me, plain, 1);
  const marked = await stopAt(plain, 3);
  expect(await getLessonProgress(me, marked)).toMatchObject({ step: 3, lastStep: 4, savedStep: 1 });
  expect((await getProgress(me, [marked])).get("l")).toMatchObject({ step: 3, lastStep: 4 });
  // Without the text it is about, the saved place counts.
  expect(await getLessonProgress(me, plain)).toMatchObject({ step: 1 });
});

test("when only exercises are left, a stop mark after them still gives a range that ends after it starts", async () => {
  const plain = lesson(["a", "b", "c"], [], "l");
  const [first, ...rest] = plain.steps;
  if (!first) throw new Error("There is no step.");
  const withExercise = { ...plain, steps: [{ ...first, core: [exercise("early")] }, ...rest] };
  await recordStep(me, withExercise, 2);
  expect(await getLessonProgress(me, withExercise)).toMatchObject({ step: 0, lastStep: 0, exercisesLeft: 1 });
  expect(await getLessonProgress(me, await stopAt(withExercise, 2))).toMatchObject({ step: 2, lastStep: 2, exercisesLeft: 1, isAtStop: true });
});

test("a done lesson opens at its stop mark as well", async () => {
  const plain = lesson(["a", "b"]);
  await recordStep(me, plain, 1);
  expect(await getLessonProgress(me, await stopAt(plain, 1))).toMatchObject({ status: "done", step: 1 });
});

test("a lesson whose place was never saved is started at its stop mark, for the page and for Today", async () => {
  const marked = await stopAt(lesson(["a", "b", "c"]), 1);
  const place = { status: "started", step: 1, lastStep: 2, isAtStop: true };
  expect(await getLessonProgress(me, marked)).toMatchObject(place);
  expect((await getProgress(me, [marked])).get("l")).toMatchObject({ ...place, doneAt: null, touchedAt: expect.any(Date) as Date });
});

test("every answer ever given comes in order, also those to questions that no lesson has", async () => {
  const at = (second: number) => new Date(Date.UTC(2026, 2, 1, 12, 0, second));
  const row = (questionId: string, second: number, result: "got-it" | "partly") =>
    ({ learnerId: me, lessonId: "gone", questionId, nodeIds: ["queues"], response: ["x"], result, answeredAt: at(second) });
  await (await getDb()).insert(questionAnswer).values([row("2027-01-05-1", 2, "partly"), row("one", 1, "got-it")]);
  expect(await getAnswerHistory(me)).toEqual([
    { questionId: "one", nodeIds: ["queues"], result: "got-it", answeredAt: at(1), comparedAt: null },
    { questionId: "2027-01-05-1", nodeIds: ["queues"], result: "partly", answeredAt: at(2), comparedAt: null },
  ]);
});

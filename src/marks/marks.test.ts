import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, expect, test } from "vitest";
import type { Lesson } from "@/content";
import { getDb, learner } from "@/db";
import { quoteAt, readText } from "@/text";
import { stubEnv } from "../../tests/support/env";
import { getMarks, getStops, passStopMark, saveMarks, type MarkInput } from "./index";

let me = "";
let count = 0;

beforeAll(async () => {
  stubEnv();
  await getDb();
});
beforeEach(async () => {
  stubEnv();
  me = await newLearner();
});

async function newLearner(): Promise<string> {
  const id = `marker-${++count}`;
  await (await getDb()).insert(learner).values({ id, name: "Learner", email: `${id}@example.test` });
  return id;
}

const lesson = (...steps: [title: string, ...paragraphs: string[]][]): Lesson => ({
  id: "l", title: "l", summary: "s", timeBox: 10, difficulty: 1, outcome: "o", sources: [],
  steps: steps.map(([title, ...paragraphs]) => ({
    title,
    core: [{ kind: "text", html: paragraphs.map((text) => `<p>${text}</p>\n`).join("") }],
    underTheHood: null,
    sources: [],
  })),
});
const first = "A queue serves whoever came first.";
const second = "Things join at the back and leave from the front.";
const third = "A stack turns that order round.";
const now = lesson(["One", first, second], ["Two", third]);

function anchor(words: string, step = 0) {
  const { title = "", ...rest } = now.steps[step] ?? { core: [], underTheHood: null };
  const { text } = readText(rest);
  const from = text.indexOf(words);
  return quoteAt(title, text, from, from + words.length);
}
const highlight = (words: string, meaning: "key-idea" | "example" | "confusing" = "key-idea", step = 0) =>
  ({ id: randomUUID(), kind: "highlight", meaning, ...anchor(words, step) }) satisfies MarkInput;
const stop = (words: string, step = 0) => ({ id: randomUUID(), kind: "stop", ...anchor(words, step) }) satisfies MarkInput;
const save = (...marks: MarkInput[]) => saveMarks(me, "l", { save: marks, remove: [] });

test("marks come back in the order of the lesson, each with its place", async () => {
  const [late, early, end] = [highlight("stack", "example", 1), highlight("queue"), stop(second)];
  await save(late, early);
  await save(end);
  expect(await getMarks(me, now)).toEqual([
    { ...early, place: { step: 0, from: 2, to: 7 } },
    { ...end, place: { step: 0, from: 35, to: 35 + second.length } },
    { ...late, place: { step: 1, from: 2, to: 7 } },
  ]);
  expect(await getMarks(await newLearner(), now)).toEqual([]);
  expect(await getMarks(me, { ...now, id: "other" })).toEqual([]);
});

test("a mark whose text is gone is kept, and comes last without a place", async () => {
  const [gone, kept] = [highlight(first), highlight("stack", "confusing", 1)];
  await save(gone, kept);
  const edited = lesson(["One", second], ["Two", third]);
  expect((await getMarks(me, edited)).map(({ quote, place }) => [quote, place?.step])).toEqual([["stack", 1], [first, undefined]]);
  expect((await getMarks(me, now))[0]).toMatchObject({ id: gone.id, place: { step: 0 } });
});

test("saving again changes the meaning, and a mark can be removed and put back", async () => {
  const mark = highlight("queue");
  await save(mark);
  await save({ ...mark, meaning: "confusing" });
  expect(await getMarks(me, now)).toMatchObject([{ id: mark.id, meaning: "confusing" }]);
  await saveMarks(me, "l", { save: [], remove: [mark.id] });
  expect(await getMarks(me, now)).toEqual([]);
  await save(mark);
  expect(await getMarks(me, now)).toMatchObject([{ id: mark.id, meaning: "key-idea" }]);
});

test("nobody can change or remove another learner's mark", async () => {
  const mark = highlight("queue");
  await save(mark);
  const other = await newLearner();
  await saveMarks(other, "l", { save: [{ ...mark, meaning: "example" }], remove: [] });
  await saveMarks(other, "l", { save: [], remove: [mark.id] });
  expect(await getMarks(me, now)).toMatchObject([{ id: mark.id, meaning: "key-idea" }]);
});

test("a lesson has one stop mark", async () => {
  const [one, two] = [stop(first), stop(third, 1)];
  await save(one);
  await save(two);
  expect(await getMarks(me, now)).toMatchObject([{ id: two.id }]);
  await saveMarks(me, "another", { save: [stop(first)], remove: [] });
  expect(await getMarks(me, now)).toHaveLength(1);
});

test("the stop mark goes once a later step is shown, and highlights stay", async () => {
  await save(stop(first), highlight("queue"));
  const kinds = async () => (await getMarks(me, now)).map(({ kind }) => kind);
  await passStopMark(me, now, { index: 0, title: "One" });
  expect(await kinds()).toEqual(["highlight", "stop"]);
  // The step is known by its title. Its number is only for one that the lesson no longer has.
  await passStopMark(me, now, { index: 1, title: "One" });
  expect(await kinds()).toEqual(["highlight", "stop"]);
  await passStopMark(me, now, { index: 0, title: "Two" });
  expect(await kinds()).toEqual(["highlight"]);
});

test("a stop mark whose words changed goes after its step too, and stays when that step is gone", async () => {
  await save(stop(first));
  await passStopMark(me, lesson(["Uno", "New."], ["Two", third]), { index: 1, title: "Two" });
  expect(await getMarks(me, now)).toHaveLength(1);
  await passStopMark(me, lesson(["One", "New."], ["Two", third]), { index: 1, title: "Two" });
  expect(await getMarks(me, now)).toHaveLength(0);
});

test("the step of each lesson's stop mark, without one that is not found", async () => {
  const other = { ...now, id: "other" };
  await save(stop(third, 1), highlight("queue"));
  await saveMarks(me, "other", { save: [stop(first)], remove: [] });
  const db = await getDb();
  const markedAt = expect.any(Date) as Date;
  expect(await getStops(db, me, [now, other])).toEqual(new Map([["l", { step: 1, markedAt }], ["other", { step: 0, markedAt }]]));
  expect(await getStops(db, me, [lesson(["One", "New."]), other])).toEqual(new Map([["other", { step: 0, markedAt }]]));
  expect(await getStops(db, me, [])).toEqual(new Map());
});

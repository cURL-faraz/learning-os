import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import type { Lesson, Question } from "@/content";
import type { LearnerDay } from "@/days";
import { getDb, learner, lessonProgress, questionAnswer, quiz } from "@/db";
import { stubEnv } from "../../tests/support/env";
import { answerAgain, answerQuiz, getBankOffer, getInterviewOffer, getEarlierQuizzes, getQuiz, getQuizQuestions, getSavedWords, getTodaysQuiz, makeQuiz, takeQuiz } from "./index";

let me = "";
const today = "2027-01-20";
const day: LearnerDay = { today, timeZone: undefined };
const at = (date: string, time = "12:00") => new Date(`${date}T${time}:00Z`);
const now = at(today);

beforeEach(async () => {
  stubEnv();
  const db = await getDb();
  await db.delete(learner);
  me = randomUUID();
  await db.insert(learner).values({ id: me, name: "Learner", email: `${me}@example.test` });
});

const short = (id: string, nodes: string[] = []): Question => ({ id, kind: "short", prompt: `What is ${id}, in words?`, answer: `Model of ${id}`, explanation: "Why it is so, in a few words.", nodes });
const lesson = (id: string, questions: Question[]): Lesson => ({
  id, title: id, summary: "s", timeBox: 10, difficulty: 1, outcome: "o", sources: [],
  steps: [{ title: "a", core: questions.map((question) => ({ kind: "question", question })), underTheHood: null, sources: [] }],
});
let vault = new Map<string, Lesson>();
const read = (ids: string[]) => Promise.resolve(new Map([...vault].filter(([id]) => ids.includes(id))));
/** The vault has these lessons, and the first ones are done. */
async function start(lessons: Lesson[], done = lessons.length) {
  vault = new Map(lessons.map((one) => [one.id, one]));
  const db = await getDb();
  for (const [index, { id }] of lessons.entries()) await db.insert(lessonProgress).values({ learnerId: me, lessonId: id, trail: ["a"], doneAt: index < done ? at("2027-01-01") : null });
}
const answered = async (questionId: string, date: string, result: "got-it" | "partly" | "not-yet" = "got-it") => {
  await (await getDb()).insert(questionAnswer).values({ learnerId: me, lessonId: "l", questionId, nodeIds: [], response: ["mine"], result, answeredAt: at(date) });
};
/** A quiz as its file gives it, with three short questions. */
const take = (date: string, about = "l") =>
  takeQuiz(me, date, {
    version: 1, date, title: `Quiz of ${date}`, author: "sample",
    questions: [1, 2, 3].map((index) => ({ id: `${date}-${index}`, lesson: about, nodes: ["n"], kind: "short", prompt: `What is number ${index} of it?`, answer: "This one.", explanation: "It is the one that was meant." })),
  }, () => true);
const make = () => makeQuiz(me, read, day, now);
const made = async () => {
  const id = await make();
  const found = id === null ? null : await getQuiz(me, id, now);
  return found?.questions.map(({ question }) => question.id) ?? null;
};

test("due first, then weak topics, then those not asked for longest, and none that was answered today", async () => {
  const questions = [short("fresh"), short("fresher"), short("same-topic", ["hard"]), short("missed", ["hard"]), short("due"), short("due-longer"), short("today"), short("never")];
  await start([lesson("l", questions)]);
  // Often right, so it is not due for a long time.
  for (const id of ["fresh", "same-topic"]) for (const date of ["2027-01-01", "2027-01-03", "2027-01-14"]) await answered(id, date);
  for (const date of ["2027-01-01", "2027-01-03", "2027-01-15"]) await answered("fresher", date);
  await answered("due-longer", "2027-01-02");
  await answered("due", "2027-01-10");
  await answered("missed", "2027-01-19", "not-yet");
  await answered("today", today, "not-yet");
  const order = await made();
  expect(order).toHaveLength(5);
  // All three are due, and what is most likely forgotten is first, as on Review.
  expect(order?.slice(0, 3)).toEqual(["due-longer", "missed", "due"]);
  expect(order?.slice(3)).toEqual(["same-topic", "never"]);
});

test("it has 5 questions, and up to 8 when more are due", async () => {
  await start([lesson("l", Array.from({ length: 12 }, (_, index) => short(`q${index}`)))]);
  expect(await made()).toHaveLength(5);
  await (await getDb()).delete(quiz);
  for (let index = 0; index < 7; index++) await answered(`q${index}`, "2027-01-02");
  expect(await made()).toHaveLength(7);
  await (await getDb()).delete(quiz);
  for (let index = 7; index < 12; index++) await answered(`q${index}`, "2027-01-02");
  expect(await made()).toHaveLength(8);
});

test("only done lessons count, and quizzes about a lesson that is still there", async () => {
  await start([lesson("l", [short("a")]), lesson("begun", [short("b"), short("c")])], 1);
  await take("2027-01-02");
  await take("2027-01-03", "gone");
  // Never opened, and too old to be offered.
  expect((await made())?.sort()).toEqual(["2027-01-02-1", "2027-01-02-2", "2027-01-02-3", "a"]);
});

test("a quiz that is still offered, or whose day has not come, is not spoiled", async () => {
  await start([lesson("l", [short("a"), short("b")])]);
  await take("2027-01-19");
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "too-few", ready: 2, isLeftOut: true, next: "after-waiting" });
  await take("2027-01-21");
  // Tomorrow that one is offered instead.
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "too-few", ready: 2, isLeftOut: true, next: "tomorrow" });
});

test("with too few it makes none, and says when there are enough again", async () => {
  await start([lesson("l", [short("a"), short("b"), short("c")])]);
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "ready", questions: 3 });
  await answered("a", today);
  await answered("b", "2027-01-02", "not-yet");
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "too-few", ready: 2, isLeftOut: true, next: "tomorrow" });
  await answered("b", today);
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "too-few", ready: 1, isLeftOut: true, next: "tomorrow" });
  expect(await make()).toBeNull();
  expect(await getTodaysQuiz(me, today, now)).toBeNull();
  // And it is so.
  expect(await getBankOffer(me, read, { today: "2027-01-21", timeZone: undefined }, at("2027-01-21"))).toEqual({ kind: "ready", questions: 3 });
});

test("what waits in a quiz from the bank is free again tomorrow, unless it was begun", async () => {
  await start([lesson("l", Array.from({ length: 5 }, (_, index) => short(`q${index}`)))]);
  const id = (await make()) ?? "";
  expect(await getInterviewOffer(me, read, day, now)).toEqual({ kind: "too-few", ready: 0, isLeftOut: true, next: "tomorrow" });
  const [first] = (await getQuiz(me, id, now))?.questions ?? [];
  await answerQuiz(me, id, { revision: 1, questionId: first?.question.id ?? "", response: ["Mine"], selfRating: "partly" }, now);
  expect(await getInterviewOffer(me, read, day, now)).toMatchObject({ kind: "too-few", next: "after-waiting" });
});

test("it says what is saved of the words of a quiz", async () => {
  await start([lesson("l", ["a", "b", "c"].map((id) => short(id)))]);
  const id = (await make()) ?? "";
  await answerQuiz(me, id, { revision: 1, questionId: "a", response: ["Mine"], selfRating: "partly" }, now);
  expect(await getSavedWords(me, ["a", "b"].map((questionId) => ({ kind: "quiz", id, questionId })))).toEqual(["Mine", null]);
});

test("at most one a day, where the learner is, also when two tabs ask at once, and it stays as it was made", async () => {
  await start([lesson("l", Array.from({ length: 9 }, (_, index) => short(`q${index}`)))]);
  const [first, second] = await Promise.all([make(), make()]);
  expect(first).toBe(second);
  const before = await getTodaysQuiz(me, today, now);
  expect(before).toMatchObject({ id: first, isFromBank: true, isOpened: true, day: today });
  // The lesson is edited, and one of its questions was answered elsewhere.
  vault = new Map([["l", lesson("l", [short("other")])]]);
  await answered("q0", today);
  expect(await make()).toBe(first);
  expect((await getTodaysQuiz(me, today, now))?.questions.map(({ question }) => question)).toEqual(before?.questions.map(({ question }) => question));
  // Where the next day has begun.
  vault = new Map([["l", lesson("l", Array.from({ length: 9 }, (_, index) => short(`q${index}`)))]]);
  const next = await makeQuiz(me, read, { today: "2027-01-21", timeZone: "Pacific/Kiritimati" }, now);
  expect(next).not.toBe(first);
  expect((await getEarlierQuizzes(me)).map(({ day }) => day)).toEqual(["2027-01-21", today]);
});

const finish = async (id: string, moment = now) => {
  const { questions = [] } = (await getQuiz(me, id, moment)) ?? {};
  for (const { question } of questions) await answerQuiz(me, id, { revision: 1, questionId: question.id, response: ["Mine"], selfRating: "got-it" }, moment);
};

test("after a quiz that was finished today there is no second one, until the next day", async () => {
  await start([lesson("l", Array.from({ length: 9 }, (_, index) => short(`q${index}`)))]);
  await take(today);
  const waiting = await getTodaysQuiz(me, today, now);
  // One waits, so none is made.
  expect(await make()).toBe(waiting?.id);
  await finish(waiting?.id ?? "");
  expect(await getBankOffer(me, read, day, now)).toEqual({ kind: "had-one" });
  expect(await make()).toBeNull();
  expect(await getBankOffer(me, read, { today: "2027-01-21", timeZone: undefined }, at("2027-01-21"))).toMatchObject({ kind: "ready" });
});

test("a quiz that arrives after one was made: it is next, and the one that was begun loses nothing", async () => {
  await start([lesson("l", Array.from({ length: 5 }, (_, index) => short(`q${index}`)))]);
  const id = (await make()) ?? "";
  await take(today);
  // Nothing was answered yet, so the new one comes first. The other is still there.
  const arrived = await getTodaysQuiz(me, today, now);
  expect(arrived).toMatchObject({ isFromBank: false });
  expect(await getQuiz(me, id, now)).toMatchObject({ isFromBank: true });
  // Begun, it is finished first.
  const [first] = (await getQuiz(me, id, now))?.questions ?? [];
  await answerQuiz(me, id, { revision: 1, questionId: first?.question.id ?? "", response: ["Mine"], selfRating: "partly" }, now);
  expect(await getTodaysQuiz(me, today, now)).toMatchObject({ id });
  // The page of the other one still works.
  expect(await getQuiz(me, arrived?.id ?? "", now)).toMatchObject({ id: arrived?.id });
  await finish(id);
  expect(await getTodaysQuiz(me, today, now)).toMatchObject({ id: arrived?.id });
  expect((await getEarlierQuizzes(me))[0]).toMatchObject({ id, answered: 5, gotIt: 4 });
});

test("a question of a quiz that was never opened stays to review after the bank asked it, whatever becomes of its file", async () => {
  await start([lesson("l", [short("a")])]);
  await take("2027-01-02");
  const id = (await make()) ?? "";
  await answerQuiz(me, id, { revision: 1, questionId: "2027-01-02-1", response: ["Mine"], selfRating: "not-yet" }, now);
  await answerQuiz(me, id, { revision: 1, questionId: "a", response: ["Mine"], selfRating: "not-yet" }, now);
  await (await getDb()).delete(quiz).where(and(eq(quiz.learnerId, me), eq(quiz.origin, "exchange")));
  // One of a lesson is to review there, not here.
  const toReview = (await getQuizQuestions(me)).filter(({ progress }) => progress.isToReview);
  expect(toReview.map(({ question }) => question.id)).toEqual(["2027-01-02-1"]);
  expect(await answerAgain(me, { questionId: "2027-01-02-1", response: ["Better"], selfRating: "got-it" })).toMatchObject({ answer: { result: "got-it" } });
});

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import type { Lesson, Question } from "@/content";
import type { LearnerDay } from "@/days";
import { getDb, interview, learner, lessonProgress, questionAnswer } from "@/db";
import { getAnswerHistory, getAnswersTo, getSchedules } from "@/progress";
import { stubEnv } from "../../tests/support/env";
import { compareGiven, getBankOffer, getInterview, getInterviewOffer, getLeftInterviews, getOpenInterview, getSavedWords, giveAnswer, judgeGiven, makeQuiz, startInterview } from "./index";

let me = "";
const day: LearnerDay = { today: "2027-01-20", timeZone: undefined };
const began = new Date("2027-01-20T12:00:00Z");
/** So many minutes after it began. */
const after = (minutes: number) => new Date(began.getTime() + minutes * 60_000);
const DAY = 24 * 60;

beforeEach(async () => {
  stubEnv();
  const db = await getDb();
  await db.delete(learner);
  me = randomUUID();
  await db.insert(learner).values({ id: me, name: "Learner", email: `${me}@example.test` });
});

const shared = { explanation: "Why it is so, in a few words.", nodes: [] };
const short = (id: string): Question => ({ ...shared, id, kind: "short", prompt: `What is ${id}?`, answer: `Model of ${id}` });
const single = (id: string): Question => ({ ...shared, id, kind: "single", prompt: `Which is ${id}?`, options: ["right", "wrong"], answer: "right" });
let vault = new Map<string, Lesson>();
const read = (ids: string[]) => Promise.resolve(new Map([...vault].filter(([id]) => ids.includes(id))));
async function learn(questions: Question[]) {
  const steps = [{ title: "a", core: questions.map((question) => ({ kind: "question" as const, question })), underTheHood: null, sources: [] }];
  vault = new Map([["l", { id: "l", title: "L", summary: "s", timeBox: 10, difficulty: 1, outcome: "o", sources: [], steps }]]);
  await (await getDb()).insert(lessonProgress).values({ learnerId: me, lessonId: "l", trail: ["a"], doneAt: new Date("2027-01-01T12:00:00Z") });
}
const start = (minutes: 10 | 20 = 10) => startInterview(me, minutes, read, day, began);
/** Three short questions and a running interview about them. */
async function begin(questions = [short("a"), short("b"), short("c")]) {
  await learn(questions);
  return (await start()) ?? "";
}
const at = (id: string, minutes: number) => getInterview(me, id, after(minutes));
const give = (id: string, questionId: string, response: string[] | null, minutes = 1, isEnd = false) => giveAnswer(me, id, { questionId, response, isEnd }, after(minutes));
const saved = async () => (await getDb()).select({ questionId: questionAnswer.questionId, result: questionAnswer.result, response: questionAnswer.response }).from(questionAnswer).where(eq(questionAnswer.learnerId, me));

test("up to 5 questions for 10 minutes and 10 for 20, short ones first, and it needs 3", async () => {
  await learn([single("s1"), single("s2"), ...Array.from({ length: 9 }, (_, index) => short(`q${index}`))]);
  expect(await getInterviewOffer(me, read, day, began)).toEqual({ kind: "ready", questions: { 10: 5, 20: 10 } });
  const view = await getInterview(me, (await start(20)) ?? "", began);
  expect(view?.questions.map(({ question }) => question.kind)).toEqual([...Array.from({ length: 9 }, () => "short"), "single"]);
  expect(view).toMatchObject({ minutes: 20, state: "running", endsAt: after(20) });
});

test("with too few there is none", async () => {
  await learn([short("a"), short("b")]);
  expect(await getInterviewOffer(me, read, day, began)).toEqual({ kind: "too-few", ready: 2, isLeftOut: false, next: null });
  expect(await start()).toBeNull();
});

test("two tabs start one interview, and its questions stay as they were", async () => {
  await learn(Array.from({ length: 6 }, (_, index) => short(`q${index}`)));
  const [first, second] = await Promise.all([start(), start(20)]);
  expect(first).toBe(second);
  const before = await at(first ?? "", 0);
  vault = new Map();
  expect(await at(first ?? "", 5)).toEqual(before);
});

test("it does not ask what waits in today's quiz, nor the quiz what waits in it", async () => {
  await learn(Array.from({ length: 8 }, (_, index) => short(`q${index}`)));
  await makeQuiz(me, read, day, began);
  expect(await getInterviewOffer(me, read, day, began)).toEqual({ kind: "ready", questions: { 10: 3, 20: 3 } });
});

test("answers are kept as they were given, without a result, until it is over", async () => {
  const id = await begin();
  let view = await give(id, "a", ["Mine"]);
  expect(view?.questions.map(({ given }) => given)).toEqual([["Mine"], undefined, undefined]);
  // A second try, or another tab, changes nothing.
  view = await give(id, "a", ["Other"]);
  expect(view?.questions[0]?.given).toEqual(["Mine"]);
  // Nor does one that skips ahead, or does not fit.
  expect((await give(id, "c", ["Mine"]))?.questions[2]?.given).toBeUndefined();
  expect((await give(id, "b", [" "]))?.questions[1]?.given).toBeUndefined();
  expect(await compareGiven(me, id, "a", after(2))).toBeNull();
  expect(await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(2))).toMatchObject({ questions: [{ answer: null }, {}, {}] });
  expect(await saved()).toEqual([]);
  // One can be left out.
  expect((await give(id, "b", null))?.questions[1]?.given).toBeNull();
  // The last one ends it.
  expect(await give(id, "c", ["Third"])).toMatchObject({ state: "ended" });
});

test("when time is up, the current answer can be finished, and it is the last one", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"]);
  expect(await at(id, 30)).toMatchObject({ state: "running" });
  expect(await give(id, "b", ["Finished late"], 30)).toMatchObject({ state: "ended", questions: [{ given: ["Mine"] }, { given: ["Finished late"] }, { given: undefined }] });
  expect((await give(id, "c", ["Too late"], 31))?.questions[2]?.given).toBeUndefined();
});

test("it can be ended early, with the current answer or without", async () => {
  const id = await begin();
  expect(await give(id, "a", ["Mine"], 1, true)).toMatchObject({ state: "ended", questions: [{ given: ["Mine"] }, {}, {}] });
  // Another tab was at the same question, and only wants to end it.
  await (await getDb()).delete(interview);
  const next = (await start()) ?? "";
  await give(next, "a", ["Mine"]);
  expect(await give(next, "a", ["Other"], 1, true)).toMatchObject({ state: "ended", questions: [{ given: ["Mine"] }, {}, {}] });
});

test("then each answer is compared once, and counts like any other", async () => {
  const id = await begin([short("a"), short("b"), single("c")]);
  await give(id, "a", ["Mine"]);
  await give(id, "b", null);
  await give(id, "c", ["wrong"]);
  expect(await getOpenInterview(me, after(3))).toMatchObject({ id });
  expect(await compareGiven(me, id, "a", after(3))).toBe("Model of a");
  expect(await compareGiven(me, id, "b", after(3))).toBeNull();
  await judgeGiven(me, id, { questionId: "a", selfRating: "partly" }, after(3));
  expect(await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(3))).toMatchObject({ questions: [{ answer: { result: "partly" } }, { answer: null }, { answer: null }] });
  expect(await getOpenInterview(me, after(3))).toMatchObject({ id });
  expect(await judgeGiven(me, id, { questionId: "c" }, after(3))).toMatchObject({ questions: [{}, {}, { answer: { result: "not-yet", response: ["wrong"] } }] });
  expect(await saved()).toEqual([{ questionId: "a", result: "partly", response: ["Mine"] }, { questionId: "c", result: "not-yet", response: ["wrong"] }]);
  expect([...(await getSchedules(me, day)).keys()].sort()).toEqual(["a", "c"]);
  // Nothing is left to do in it.
  expect(await getOpenInterview(me, after(3))).toBeNull();
});

test("left for a day, it ends by itself with what was answered, and its words can still be compared", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"]);
  expect(await at(id, DAY - 1)).toMatchObject({ state: "running" });
  expect(await at(id, DAY)).toMatchObject({ state: "left" });
  expect(await getOpenInterview(me, after(3 * DAY))).toMatchObject({ id, state: "left" });
  expect(await compareGiven(me, id, "a", after(3 * DAY))).toBe("Model of a");
  await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(3 * DAY));
  expect(await getOpenInterview(me, after(3 * DAY))).toBeNull();
  // The words for the current question were only in the browser until now.
  expect(await give(id, "b", ["Typed the day before"], 3 * DAY)).toMatchObject({ state: "ended", questions: [{}, { given: ["Typed the day before"] }, { given: undefined }] });
  expect(await getOpenInterview(me, after(3 * DAY))).toMatchObject({ id });
  await judgeGiven(me, id, { questionId: "b", selfRating: "got-it" }, after(3 * DAY));
  expect(await getOpenInterview(me, after(3 * DAY))).toBeNull();
});

test("one that was left without an answer is over, and in the way of nothing", async () => {
  const id = await begin();
  expect(await getOpenInterview(me, after(DAY - 1))).toMatchObject({ id });
  expect(await getOpenInterview(me, after(DAY))).toBeNull();
  const next = await startInterview(me, 10, read, { today: "2027-01-21", timeZone: undefined }, after(DAY));
  expect(next).not.toBe(id);
  // Before that, the one that runs is the only one.
  expect(await startInterview(me, 20, read, day, after(DAY + 5))).toBe(next);
});

test("one that was left names the question whose words may still be in a browser, until that has an answer", async () => {
  const id = await begin();
  await give(id, "a", null);
  expect(await getLeftInterviews(me, after(DAY - 1))).toEqual([]);
  expect(await getLeftInterviews(me, after(2 * DAY))).toEqual([{ id, beganAt: began, questionId: "b" }]);
  expect(await getLeftInterviews("someone", after(2 * DAY))).toEqual([]);
  await give(id, "b", ["Typed the day before"], 2 * DAY);
  expect(await getLeftInterviews(me, after(2 * DAY))).toEqual([]);
});

test("also when all its other answers are compared", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"]);
  await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(2 * DAY));
  expect(await getLeftInterviews(me, after(2 * DAY))).toMatchObject([{ id, questionId: "b" }]);
});

test("an answer is from the moment it was given, however late it is compared, and a later one stays the latest", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"], 1);
  await give(id, "b", ["Mine"], 2, true);
  // Answered on Review before the interview is compared.
  await (await getDb()).insert(questionAnswer).values({ learnerId: me, lessonId: "l", questionId: "a", nodeIds: [], response: ["Later"], result: "got-it", answeredAt: after(DAY) });
  for (const questionId of ["a", "b"]) await judgeGiven(me, id, { questionId, selfRating: "not-yet" }, after(2 * DAY));
  expect((await getAnswerHistory(me)).map(({ questionId, result, answeredAt }) => [questionId, result, answeredAt])).toEqual([["a", "not-yet", after(1)], ["b", "not-yet", after(2)], ["a", "got-it", after(DAY)]]);
  expect((await getAnswersTo(me, [short("a")])).get("a")).toMatchObject({ isToReview: false, answer: { response: ["Later"] } });
  const on = (today: string) => getSchedules(me, { today, timeZone: undefined });
  // Compared on this day, so they were seen then.
  expect((await on("2027-01-22")).get("b")).toMatchObject({ lastDay: "2027-01-20", isSeenToday: true, isDue: false });
  expect((await on("2027-01-23")).get("b")).toMatchObject({ lastDay: "2027-01-20", isSeenToday: false, isDue: true });
  expect((await on("2027-01-22")).get("a")).toMatchObject({ lastDay: "2027-01-21", isSeenToday: true });
});

test("on the day it is compared, nothing asks its questions again, and the day after there are enough", async () => {
  const id = await begin();
  for (const questionId of ["a", "b", "c"]) await give(id, questionId, ["Mine"]);
  const [nextDay, dayAfter] = ["2027-01-21", "2027-01-22"].map((today) => ({ today, timeZone: undefined }));
  if (!nextDay || !dayAfter) throw new Error("There is no day.");
  const offers = async (day: LearnerDay, minutes: number) => [await getInterviewOffer(me, read, day, after(minutes)), await getBankOffer(me, read, day, after(minutes))];
  // It waits, however many days go by.
  for (const offer of await offers(nextDay, DAY)) expect(offer).toMatchObject({ kind: "too-few", ready: 0, next: "after-waiting" });
  for (const questionId of ["a", "b"]) await judgeGiven(me, id, { questionId, selfRating: "not-yet" }, after(DAY));
  for (const offer of await offers(nextDay, DAY)) expect(offer).toMatchObject({ kind: "too-few", ready: 0, next: "after-waiting" });
  await judgeGiven(me, id, { questionId: "c", selfRating: "not-yet" }, after(DAY));
  for (const offer of await offers(nextDay, DAY)) expect(offer).toEqual({ kind: "too-few", ready: 0, isLeftOut: true, next: "tomorrow" });
  expect(await startInterview(me, 10, read, nextDay, after(DAY))).toBeNull();
  // And it is so.
  for (const offer of await offers(dayAfter, 2 * DAY)) expect(offer.kind).toBe("ready");
});

test("one from before the moments were kept counts from when the interview ended", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"], 4, true);
  await (await getDb()).update(interview).set({ givenAt: {} });
  await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(DAY));
  expect((await getAnswerHistory(me))[0]?.answeredAt).toEqual(after(4));
});

test("it says what is saved of the learner's words, for each place that is asked for, and nothing else", async () => {
  const id = await begin();
  await give(id, "a", ["Mine"]);
  await give(id, "b", null);
  const places = [["interview", id, "a"], ["interview", id, "b"], ["interview", id, "c"], ["interview", randomUUID(), "a"], ["quiz", id, "a"]] as const;
  const asked = places.map(([kind, id, questionId]) => ({ kind, id, questionId }));
  expect(await getSavedWords(me, asked)).toEqual(["Mine", null, null, null, null]);
  expect(await getSavedWords("someone", asked)).toEqual([null, null, null, null, null]);
  expect(await getSavedWords(me, [])).toEqual([]);
});

test("words that the database cannot hold as they are do not get lost", async () => {
  const id = await begin();
  expect(await give(id, "a", ["Zero \0 and half \uD83D."], 1, true)).toMatchObject({ questions: [{ given: ["Zero \uFFFD and half \uFFFD."] }, {}, {}] });
  await judgeGiven(me, id, { questionId: "a", selfRating: "got-it" }, after(2));
  expect(await saved()).toMatchObject([{ response: ["Zero \uFFFD and half \uFFFD."] }]);
});

test("of another learner there is nothing to see", async () => {
  const id = await begin();
  expect(await getInterview("someone", id, began)).toBeNull();
  expect(await giveAnswer("someone", id, { questionId: "a", response: ["x"], isEnd: true }, began)).toBeNull();
});

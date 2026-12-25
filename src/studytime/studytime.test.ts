import { beforeAll, beforeEach, expect, test } from "vitest";
import { getDb, learner } from "@/db";
import { stubEnv } from "../../tests/support/env";
import { countMinute, getStudyTime, type StudyKind } from "./index";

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

const START = Date.parse("2026-03-01T12:00:00Z");
/** A page says that a minute is full, so many seconds after the start. */
const tell = (seconds: number, { kind = "lesson", id = crypto.randomUUID(), timeZone }: { kind?: StudyKind; id?: string; timeZone?: string } = {}) =>
  countMinute(me, { id, kind }, timeZone, new Date(START + seconds * 1000));
const minutes = async () => (await getStudyTime(me)).reduce((sum, day) => sum + day.minutes, 0);

test("a minute counts for its day and kind", async () => {
  expect(await getStudyTime(me)).toEqual([]);
  await tell(60);
  await tell(120);
  await tell(180, { kind: "review" });
  await tell(86_400);
  expect(await getStudyTime(me)).toEqual([
    { day: "2026-03-01", kind: "lesson", minutes: 2 },
    { day: "2026-03-01", kind: "review", minutes: 1 },
    { day: "2026-03-02", kind: "lesson", minutes: 1 },
  ]);
});

test("two tabs or devices at once count once", async () => {
  // For five minutes, the second one half a minute behind.
  for (let minute = 1; minute <= 5; minute++) {
    await tell(minute * 60);
    await tell(minute * 60 + 30, { kind: "review" });
  }
  expect(await minutes()).toBe(5);
});

test("two at the same moment count once", async () => {
  await Promise.all([tell(60), tell(60), tell(60, { kind: "quiz" })]);
  expect(await minutes()).toBe(1);
});

test("a message that comes twice counts once, however late", async () => {
  await tell(60, { id: "00000000-0000-4000-8000-000000000001" });
  await tell(61, { id: "00000000-0000-4000-8000-000000000001" });
  await tell(3600, { id: "00000000-0000-4000-8000-000000000001" });
  expect(await minutes()).toBe(1);
});

test("messages that come a little early or late all count, for hours", async () => {
  for (let minute = 1; minute <= 180; minute++) await tell(minute * 60 + (minute % 2 ? 4 : -4));
  expect(await minutes()).toBe(180);
});

test("a page that sends far too much never gets more minutes than have passed", async () => {
  for (let second = 60; second <= 660; second += 5) await tell(second);
  expect(await minutes()).toBe(11);
});

test("what was held up on its way and comes all at once counts as one minute", async () => {
  await tell(60);
  for (let late = 0; late < 10; late++) await tell(660 + late / 10);
  expect(await minutes()).toBe(2);
});

test("a break is not made up for", async () => {
  await tell(60);
  await tell(7200);
  await tell(7201);
  expect(await minutes()).toBe(2);
});

test("a minute belongs to the day where the learner is, also when the clocks change", async () => {
  await tell(11 * 3600, { timeZone: "Europe/Paris" }); // midnight there
  await tell(11 * 3600 - 60, { timeZone: "Europe/Paris" }); // from another server, a little behind
  await tell(12 * 3600, { timeZone: "America/New_York" }); // travelled: 19:00 there
  expect(await getStudyTime(me)).toEqual([
    { day: "2026-03-01", kind: "lesson", minutes: 1 },
    { day: "2026-03-02", kind: "lesson", minutes: 1 },
  ]);
});

test("one learner's minutes are not another's", async () => {
  await tell(60);
  expect(await getStudyTime("somebody-else")).toEqual([]);
});

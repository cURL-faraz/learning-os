import { expect, test } from "vitest";
import { dayIn } from "@/days";
import { schedulesOf, type PastAnswer, type Schedule } from "./index";

const [good, hard, again] = ["got-it", "partly", "not-yet"] as const;
const answer = (at: string, result: PastAnswer["result"] = good): PastAnswer => ({ questionId: "one", answeredAt: new Date(at.includes("T") ? at : `${at}T12:00:00Z`), result });
function scheduleOf(answers: PastAnswer[], day: Parameters<typeof schedulesOf>[1]): Schedule {
  const schedule = schedulesOf(answers, day).get("one");
  if (!schedule) throw new Error("No schedule.");
  return schedule;
}
/** The schedule on this day, in UTC. */
const on = (today: string, ...answers: PastAnswer[]) => scheduleOf(answers, { today, timeZone: undefined });
const dueDay = (...answers: PastAnswer[]) => on("2026-03-01", ...answers).dueDay;

test("a question comes back later after Got it than after Partly, and after Not yet the next day", () => {
  expect([good, hard, again].map((result) => dueDay(answer("2026-03-01", result)))).toEqual(["2026-03-03", "2026-03-02", "2026-03-02"]);
});

test("each Got it on time makes the wait longer, and a Not yet makes it short again", () => {
  const answers = [answer("2026-03-01")];
  const waits = [2];
  for (let round = 0; round < 3; round++) {
    const due = dueDay(...answers);
    answers.push(answer(due));
    waits.push((Date.parse(dueDay(...answers)) - Date.parse(due)) / 86_400_000);
  }
  expect(waits).toEqual(waits.toSorted((a, b) => a - b));
  expect(new Set(waits).size).toBe(4);
  const last = dueDay(...answers);
  const wait = (Date.parse(dueDay(...answers, answer(last, again))) - Date.parse(last)) / 86_400_000;
  expect(wait).toBeLessThan(waits[2] ?? 0);
});

test("the same answers give the same day, whenever it is asked", () => {
  const answers = [answer("2026-03-01"), answer("2026-03-04", hard), answer("2026-03-09"), answer("2026-04-02", again), answer("2026-04-03")];
  const { dueDay } = on("2026-04-03", ...answers);
  for (const today of ["2026-04-03", "2026-05-01", "2030-01-01"]) expect(on(today, ...answers).dueDay).toBe(dueDay);
});

test("due from its day on, and never on the day of the answer", () => {
  const first = answer("2026-03-01");
  expect(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-20"].map((today) => on(today, first).isDue)).toEqual([false, false, true, true]);
  // Many answers on one day, also bad ones before.
  const [morning, noon, evening] = [answer("2026-03-20T08:00:00Z", again), answer("2026-03-20T12:00:00Z", again), answer("2026-03-20T20:00:00Z")];
  expect(on("2026-03-20", first, morning, noon, evening)).toMatchObject({ isDue: false, lastDay: "2026-03-20" });
  expect(on("2026-03-21", first, morning, noon, evening).isDue).toBe(true);
});

test("answering again on the same day does not make the wait longer", () => {
  const once = dueDay(answer("2026-03-01T08:00:00Z"));
  expect(dueDay(answer("2026-03-01T08:00:00Z"), answer("2026-03-01T09:00:00Z"), answer("2026-03-01T10:00:00Z"))).toBe(once);
});

test("days are the learner's own: around midnight, and in another time zone", () => {
  const late = answer("2026-03-01T22:30:00Z");
  const due = (timeZone: string) => scheduleOf([late], { today: "2026-03-01", timeZone }).dueDay;
  // Before midnight in London, after it in Paris, and long after it in Auckland.
  expect([due("Europe/London"), due("Pacific/Auckland")]).toEqual(["2026-03-03", "2026-03-04"]);
  expect(scheduleOf([answer("2026-03-01T22:59:59Z")], { today: "2026-03-01", timeZone: "Europe/Paris" }).dueDay).toBe("2026-03-03");
  expect(scheduleOf([answer("2026-03-01T23:00:00Z")], { today: "2026-03-02", timeZone: "Europe/Paris" }).dueDay).toBe("2026-03-04");
});

test("a night with a change to or from summer time is one night", () => {
  const timeZone = "Europe/Paris";
  const day = dayIn(timeZone);
  for (const [evening, next] of [["2026-03-28T22:30:00Z", "2026-03-30"], ["2026-10-24T21:30:00Z", "2026-10-26"]] as const) {
    const { dueDay, lastDay } = scheduleOf([answer(evening)], { today: day(new Date(evening)), timeZone });
    expect([lastDay < dueDay, dueDay]).toEqual([true, next]);
  }
});

test("what was answered long ago is less likely known, but a strong one holds longer", () => {
  const today = "2026-04-01";
  const fresh = on(today, answer("2026-03-31"));
  const old = on(today, answer("2026-03-01"));
  const strong = on(today, answer("2026-01-01"), answer("2026-01-20"), answer("2026-03-01"));
  expect(old.recall).toBeLessThan(strong.recall);
  expect(old.recall).toBeLessThan(fresh.recall);
  expect(on("2026-03-01", answer("2026-03-01")).recall).toBe(1);
});

test("a question counts as reviewed today when it was answered today and on an earlier day", () => {
  const reviewed = (...answers: PastAnswer[]) => on("2026-03-05", ...answers).isReviewedToday;
  expect(reviewed(answer("2026-03-01"), answer("2026-03-05", again))).toBe(true);
  expect(reviewed(answer("2026-03-05T08:00:00Z"), answer("2026-03-05T09:00:00Z"))).toBe(false);
  expect(reviewed(answer("2026-03-01"), answer("2026-03-04"))).toBe(false);
});

/** One that was given in an interview, and compared at another moment. */
const compared = (at: string, comparedAt: string, result: PastAnswer["result"] = good): PastAnswer => ({ ...answer(at, result), comparedAt: new Date(comparedAt.includes("T") ? comparedAt : `${comparedAt}T12:00:00Z`) });

test("the day an answer was compared is a day the question was seen, and the wait goes on from when it was given", () => {
  const late = compared("2026-03-01", "2026-03-02", again);
  // Without the later moment it is due on day 2.
  expect(on("2026-03-02", answer("2026-03-01", again))).toMatchObject({ isDue: true, isSeenToday: false, isReviewedToday: false });
  expect(on("2026-03-02", late)).toMatchObject({ lastDay: "2026-03-01", isDue: false, isSeenToday: true, isReviewedToday: true, dueDay: "2026-03-03" });
  expect(on("2026-03-03", late)).toMatchObject({ isDue: true, isSeenToday: false, isReviewedToday: false });
  // A day that was to come anyway stays.
  expect(on("2026-03-02", compared("2026-03-01", "2026-03-02")).dueDay).toBe("2026-03-03");
  expect(on("2026-03-02", late).recall).toBe(on("2026-03-02", answer("2026-03-01", again)).recall);
  // On the same day it changes nothing.
  expect(on("2026-03-02", compared("2026-03-01T10:00:00Z", "2026-03-01T11:00:00Z"))).toEqual(on("2026-03-02", answer("2026-03-01T10:00:00Z")));
});

test("an answer after comparing on that day makes no wait longer, and one before it does", () => {
  const late = compared("2026-03-01", "2026-03-04T12:00:00Z");
  const dueAfter = (time: string) => on("2026-03-04", late, answer(`2026-03-04T${time}:00Z`)).dueDay;
  const comesBack = dueDay(answer("2026-03-01"), answer("2026-03-04"));
  expect(dueAfter("11:00")).toBe(comesBack);
  expect(dueAfter("12:10") < comesBack).toBe(true);
});

test("answers out of order are no reason to fail, and never bring a question back sooner", () => {
  const inOrder = dueDay(answer("2026-03-10"), answer("2026-03-10"));
  expect(dueDay(answer("2026-03-10"), answer("2026-03-01"))).toBe(inOrder);
});

test("each question has its own schedule, however the answers are mixed", () => {
  const [one, two] = [[answer("2026-03-01"), answer("2026-03-05")], [answer("2026-03-02", again), answer("2026-03-06", hard)]].map((answers, index) =>
    answers.map((given) => ({ ...given, questionId: String(index) })),
  );
  const day = { today: "2026-03-10", timeZone: undefined };
  const mixed = schedulesOf([...(one ?? []), ...(two ?? [])].toSorted((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime()), day);
  expect(mixed).toEqual(new Map([...schedulesOf(one ?? [], day), ...schedulesOf(two ?? [], day)]));
  expect(schedulesOf([], day).size).toBe(0);
});

test("five thousand answers take milliseconds", () => {
  const answers = Array.from({ length: 5000 }, (_, index) => ({ ...answer(new Date(Date.UTC(2026, 0, 1, index)).toISOString()), questionId: String(index % 500) }));
  const start = performance.now();
  expect(schedulesOf(answers, { today: "2026-12-01", timeZone: "Europe/Paris" }).size).toBe(500);
  // It takes about 20. The rest is room for a busy machine.
  expect(performance.now() - start).toBeLessThan(500);
});

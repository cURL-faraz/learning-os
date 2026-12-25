import { expect, test } from "vitest";
import { addDays } from "@/days";
import { heldOf, minutesByWeek, strengthsOf, type AnswerGiven } from "./index";

type Result = AnswerGiven["result"];
const results: Record<string, Result> = { G: "got-it", P: "partly", N: "not-yet" };

/** Answers written as "question result day", in the order they were given, at noon in UTC. */
const answers = (...given: string[]): AnswerGiven[] =>
  given.map((text) => {
    const [questionId = "", result = "", day = "01"] = text.split(" ");
    return { questionId, nodeIds: ["queues"], result: results[result] ?? "got-it", answeredAt: new Date(`2026-03-${day}T12:00:00Z`) };
  });
const strengthIn = (given: AnswerGiven[], timeZone?: string) => strengthsOf(given, { today: "2026-03-31", timeZone }).get("queues");
const strength = (...given: string[]) => strengthIn(answers(...given));

test("under 3 answers it is too early to say", () => {
  expect(strength("a N")).toEqual({ level: "too-early", results: ["not-yet"], isLaterDayMissing: false, isAnsweredToday: false });
  expect(strength("a N", "b N")?.level).toBe("too-early");
  expect(strength("a N", "b N", "c N")?.level).toBe("weak");
});

test("under half is weak, and Partly is a half", () => {
  expect(strength("a G", "b N", "c N")?.level).toBe("weak"); // 1 of 3
  expect(strength("a G", "b G", "c N", "d N")?.level).toBe("getting-there"); // 2 of 4
  expect(strength("a P", "b P", "c P")?.level).toBe("getting-there"); // 1½ of 3
  expect(strength("a P", "b P", "c N")?.level).toBe("weak"); // 1 of 3
});

test("strong needs 80%, and one Got it at least a day after an earlier answer to that question", () => {
  expect(strength("a G 01", "b G 01", "c G 01", "d G 01", "e N 01", "a G 02")?.level).toBe("strong"); // 5 of 6
  expect(strength("a G 01", "a G 02", "b G 01", "c G 01", "d N 01")?.level).toBe("strong"); // 4 of 5, exactly 80%
  expect(strength("a G 01", "a G 02", "b G 01", "c P 01", "d N 01")?.level).toBe("getting-there"); // 3½ of 5
  expect(strength("a G 01", "b G 01", "c G 01")?.level).toBe("getting-there"); // 100%, but never after a day
  expect(strength("a G 01", "b G 02", "c G 03")?.level).toBe("getting-there"); // each question only once
  expect(strength("a G 01", "a P 02", "b G 01", "c G 01")?.level).toBe("getting-there"); // 3½ of 4; what came back was Partly
});

test("it says when only the day is missing to be strong", () => {
  expect(strength("a G 01", "b G 01", "c G 01")?.isLaterDayMissing).toBe(true);
  expect(strength("a G 01", "b G 01", "c N 01")?.isLaterDayMissing).toBe(false);
});

test("a day later is a later day where the learner is", () => {
  const given = answers("a G", "a G", "b G", "c G");
  const at = (first: string, second: string) => given.map((answer, index) => ({ ...answer, answeredAt: new Date(index === 1 ? second : first) }));
  const overMidnight = at("2026-03-01T22:50:00Z", "2026-03-01T23:10:00Z");
  expect(strengthIn(overMidnight, "Europe/Paris")?.level).toBe("strong");
  expect(strengthIn(overMidnight)?.level).toBe("getting-there");
});

test("only the last 2 answers to a question count", () => {
  expect(strength("a N 01", "a N 02", "a N 03", "a G 04", "a G 05")?.level).toBe("too-early");
  expect(strength("a N 01", "a N 02", "a G 03", "a G 04", "b G 04")).toEqual({ level: "strong", results: ["got-it", "got-it", "got-it"], isLaterDayMissing: false, isAnsweredToday: false });
});

test("only the last 10 of those count", () => {
  const old = ["a N 01", "b N 01", "c N 01"];
  const late = Array.from({ length: 10 }, (_, index) => `q${index} ${index < 5 ? "G" : "N"} 02`);
  expect(strength(...old, ...late)).toMatchObject({ level: "getting-there", results: [...Array<Result>(5).fill("got-it"), ...Array<Result>(5).fill("not-yet")] });
  // The earlier answer that makes it a day later may itself be too old to count.
  expect(strength("a G 01", ...Array.from({ length: 9 }, (_, index) => `q${index} G 02`), "a G 02")?.level).toBe("strong");
});

test("an answer counts for each of its topics, and for no other", () => {
  const both = answers("a G", "b G", "c G").map((answer) => ({ ...answer, nodeIds: ["queues", "stacks"] }));
  expect([...strengthsOf(both, { today: "2026-03-31", timeZone: undefined })].map(([id, { results }]) => [id, results.length])).toEqual([["queues", 3], ["stacks", 3]]);
});

test("what still holds is the share of Got it among answers a day or more after an earlier one to the same question", () => {
  const held = (...given: string[]) => heldOf(answers(...given), undefined);
  expect(held()).toEqual({ gotIt: 0, total: 0 });
  expect(held("a G 01", "a G 01", "b G 02")).toEqual({ gotIt: 0, total: 0 });
  // Of a: the ones on day 2 and 9, and the first one on day 3. Of b: the one on day 4.
  expect(held("a N 01", "a G 02", "b G 02", "a P 03", "a G 03", "b N 04", "a G 09")).toEqual({ gotIt: 2, total: 4 });
});

test("a day later counts there as well, where the learner is", () => {
  const given = ["2026-03-01T22:50:00Z", "2026-03-01T23:10:00Z"].map((at): AnswerGiven => ({ questionId: "a", nodeIds: [], result: "got-it", answeredAt: new Date(at) }));
  expect(heldOf(given, "Europe/Paris")).toEqual({ gotIt: 1, total: 1 });
  expect(heldOf(given, undefined)).toEqual({ gotIt: 0, total: 0 });
});

test("minutes add up by week, from Monday to Sunday, also over the change to summer time", () => {
  const days = [
    { day: "2026-03-22", kind: "lesson", minutes: 5 }, // a Sunday
    { day: "2026-03-23", kind: "lesson", minutes: 20 },
    { day: "2026-03-29", kind: "review", minutes: 7 },
    { day: "2026-03-29", kind: "lesson", minutes: 3 },
    { day: "2026-04-06", kind: "quiz", minutes: 4 },
  ] as const;
  expect(minutesByWeek(days, "2026-04-08")).toEqual([
    { monday: "2026-03-16", total: 5, kinds: { lesson: 5 } },
    { monday: "2026-03-23", total: 30, kinds: { lesson: 23, review: 7 } },
    { monday: "2026-03-30", total: 0, kinds: {} },
    { monday: "2026-04-06", total: 4, kinds: { quiz: 4 } },
  ]);
});

test("the weeks begin with the first that has minutes, and are the last 12 at most", () => {
  expect(minutesByWeek([], "2026-04-08")).toEqual([]);
  const everyDay = Array.from({ length: 365 }, (_, index) => ({ day: addDays("2026-01-01", index), kind: "lesson" as const, minutes: 10 }));
  const weeks = minutesByWeek(everyDay, "2026-12-31"); // a Thursday
  expect(weeks.map(({ total }) => total)).toEqual([...Array<number>(11).fill(70), 40]);
  expect(weeks.at(0)?.monday).toBe("2026-10-12");
  // Travelling west can make today a day that is before the last one that counted.
  expect(minutesByWeek([{ day: "2026-04-06", kind: "quiz", minutes: 4 }], "2026-04-05").map(({ total }) => total)).toEqual([4]);
});

test("only the first answer to a question on a day counts, for strength and for what still holds", () => {
  // A second try after seeing the answer, three times over.
  expect(strength("a N 01", "a G 01", "b N 01", "b G 01", "c N 01", "c G 01")).toMatchObject({ level: "weak", results: ["not-yet", "not-yet", "not-yet"] });
  expect(strength("a N 01", "a N 01", "a N 01")?.level).toBe("too-early");
  // On day 2 the questions came back, and were Not yet at first.
  const cameBack = ["a G 01", "b G 01", "c G 01", "d G 01", "e G 01", "a N 02", "a G 02"];
  expect(strength(...cameBack)).toMatchObject({ level: "getting-there", results: [...Array<Result>(5).fill("got-it"), "not-yet"], isLaterDayMissing: true });
  expect(heldOf(answers(...cameBack), undefined)).toEqual({ gotIt: 0, total: 1 });
  // Nor does a wrong second try take anything away.
  expect(heldOf(answers("a G 01", "a G 02", "a N 02"), undefined)).toEqual({ gotIt: 1, total: 1 });
});

test("it says whether a topic had an answer today, also one that does not count", () => {
  const on = (today: string) => strengthsOf(answers("a N 01", "a N 02", "a G 02"), { today, timeZone: undefined }).get("queues")?.isAnsweredToday;
  expect([on("2026-03-02"), on("2026-03-03")]).toEqual([true, false]);
});

test("an answer after comparing an interview on that day is a second try, and one before it counts", () => {
  // Given on day 1, and compared on day 2 at noon.
  const late = answers("a N 01", "b N 01", "c N 01").map((answer) => ({ ...answer, comparedAt: new Date("2026-03-02T12:00:00Z") }));
  const at = (time: string) => answers("a G 02", "b G 02", "c G 02").map((answer) => ({ ...answer, answeredAt: new Date(time) }));
  const [before, after, nextDay] = [at("2026-03-02T11:50:00Z"), at("2026-03-02T12:10:00Z"), at("2026-03-03T08:00:00Z")];
  expect(strengthIn([...late, ...after])).toMatchObject({ level: "weak", results: ["not-yet", "not-yet", "not-yet"] });
  expect(heldOf([...late, ...after], undefined)).toEqual({ gotIt: 0, total: 0 });
  expect(heldOf([...late, ...before], undefined)).toEqual({ gotIt: 3, total: 3 });
  expect(heldOf([...late, ...after, ...nextDay], undefined)).toEqual({ gotIt: 3, total: 3 });
  // Their topic was seen that day.
  expect(strengthsOf(late, { today: "2026-03-02", timeZone: undefined }).get("queues")?.isAnsweredToday).toBe(true);
});

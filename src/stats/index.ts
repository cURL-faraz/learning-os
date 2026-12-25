import { addDays, dayIn, daysBetween, type LearnerDay } from "@/days";
import type { PastAnswer } from "@/schedule";
import type { StudyDay, StudyKind } from "@/studytime";

// Pure: says how things stand from what is saved, and stores nothing. The rules are in docs/spec/0003-quiz-and-stats.md.

type Result = PastAnswer["result"];

export interface AnswerGiven extends PastAnswer {
  /** The nodes it gave evidence for. */
  nodeIds: readonly string[];
}

export interface Strength {
  level: "weak" | "getting-there" | "strong" | "too-early";
  /** The answers it is made of, the oldest first. */
  results: Result[];
  /** It would be strong, had one of them been Got it a day or more after an earlier answer to its question. */
  isLaterDayMissing: boolean;
  /** One of its questions was answered today, whether that counted or not. */
  isAnsweredToday: boolean;
}

const FEWEST = 3;
const MOST = 10;
const MOST_PER_QUESTION = 2;

/** How well each node holds that has an answer, by its id. The answers are in the order they were given. */
export function strengthsOf(answers: readonly AnswerGiven[], { today, timeZone }: LearnerDay): ReadonlyMap<string, Strength> {
  const dayOf = dayIn(timeZone);
  const answeredToday = new Set(answers.flatMap(({ nodeIds, answeredAt }) => (dayOf(answeredAt) === today ? nodeIds : [])));
  const counted = new Map<string, CountedAnswer[]>();
  for (const answer of firstOfEachDay(answers, timeZone).reverse()) {
    for (const nodeId of new Set(answer.nodeIds)) {
      const later = counted.get(nodeId) ?? [];
      counted.set(nodeId, later);
      const isCounted = later.length < MOST && later.filter(({ questionId }) => questionId === answer.questionId).length < MOST_PER_QUESTION;
      if (isCounted) later.push(answer);
    }
  }
  return new Map(
    [...counted].map(([nodeId, latest]) => {
      const results = latest.map(({ result }) => result).reverse();
      const hasHeld = latest.some((answer) => answer.result === "got-it" && answer.cameBack);
      const level = levelOf(results);
      const isLaterDayMissing = level === "strong" && !hasHeld;
      return [nodeId, { level: isLaterDayMissing ? "getting-there" : level, results, isLaterDayMissing, isAnsweredToday: answeredToday.has(nodeId) }];
    }),
  );
}

function levelOf(results: readonly Result[]): Strength["level"] {
  if (results.length < FEWEST) return "too-early";
  const amount = (wanted: Result) => results.filter((result) => result === wanted).length;
  // Counted in halves, so that every number is whole.
  const [halves, all] = [2 * amount("got-it") + amount("partly"), 2 * results.length];
  if (halves * 100 < all * 50) return "weak";
  return halves * 100 >= all * 80 ? "strong" : "getting-there";
}

/** How many of the questions that came back on a later day were Got it then. */
export function heldOf(answers: readonly AnswerGiven[], timeZone: string | undefined): { gotIt: number; total: number } {
  const cameBack = firstOfEachDay(answers, timeZone).filter((answer) => answer.cameBack);
  return { gotIt: cameBack.filter(({ result }) => result === "got-it").length, total: cameBack.length };
}

interface CountedAnswer extends AnswerGiven {
  /** Its question was answered on an earlier day, too. */
  cameBack: boolean;
}

/**
 * The first answer to each question on each of the learner's days. The only ones that count: a second
 * try, minutes after seeing the answer, says nothing about knowing it.
 */
function firstOfEachDay(answers: readonly AnswerGiven[], timeZone: string | undefined): CountedAnswer[] {
  const dayOf = dayIn(timeZone);
  const lastDays = new Map<string, string>();
  return answers.flatMap((answer) => {
    const day = dayOf(answer.answeredAt);
    const last = lastDays.get(answer.questionId);
    if (last !== undefined && last >= day) return [];
    lastDays.set(answer.questionId, day);
    return [{ ...answer, cameBack: last !== undefined }];
  });
}

export interface Week {
  /** Its first day. */
  monday: string;
  total: number;
  kinds: Partial<Record<StudyKind, number>>;
}

const WEEKS = 12;

/** The minutes of each week from the first with any until this one, the last 12 at most. */
export function minutesByWeek(days: readonly StudyDay[], today: string): Week[] {
  if (!days.length) return [];
  const all = days.map(({ day }) => day).sort();
  // The last one can be after today, when the learner travelled west since.
  const last = mondayOf([today, ...all].sort().at(-1) ?? today);
  const amount = Math.min(WEEKS, daysBetween(mondayOf(all[0] ?? today), last) / 7 + 1);
  const weeks = Array.from({ length: amount }, (_, index): Week => ({ monday: addDays(last, 7 * (index + 1 - amount)), total: 0, kinds: {} }));
  const byMonday = new Map(weeks.map((week) => [week.monday, week]));
  for (const { day, kind, minutes } of days) {
    const week = byMonday.get(mondayOf(day));
    if (!week) continue;
    week.total += minutes;
    week.kinds[kind] = (week.kinds[kind] ?? 0) + minutes;
  }
  return weeks;
}

// 1 January 2024 was a Monday.
const mondayOf = (day: string) => addDays(day, -(((daysBetween("2024-01-01", day) % 7) + 7) % 7));

import { fsrs, Rating, type FSRSState, type Grade } from "ts-fsrs";
import { addDays, daysBetween, type LearnerDay } from "@/days";
import { seenIn, type PastAnswer } from "./seen";

// Pure: works out when questions are due from the answers alone, and stores nothing (ADR 12).

export { seenIn, type PastAnswer } from "./seen";

export interface Schedule {
  /** The day of the latest answer. */
  lastDay: string;
  /** The day the question comes back, at least one after it was last seen. */
  dueDay: string;
  /** Answered or compared today. */
  isSeenToday: boolean;
  /** Seen today, and answered on an earlier day before that. */
  isReviewedToday: boolean;
  /** That day has come. */
  isDue: boolean;
  /** How likely the learner still knows it today, from 0 to 1. */
  recall: number;
}

// No short-term steps: they are minutes, and here the shortest wait is until the learner's next day.
const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: false, enable_short_term: false });

const grades: Record<PastAnswer["result"], Grade> = { "got-it": Rating.Good, partly: Rating.Hard, "not-yet": Rating.Again };

/** The schedule of every question in these answers, by question id. The answers are in the order they were given. */
export function schedulesOf(answers: Iterable<PastAnswer>, { today, timeZone }: LearnerDay): ReadonlyMap<string, Schedule> {
  const { inOrder, lastSeen } = seenIn(answers, timeZone);
  const memories = new Map<string, { state: FSRSState; firstDay: string; lastDay: string; dueDay: string }>();
  for (const { answer: { questionId, result }, day, isSecondTry } of inOrder) {
    const before = memories.get(questionId);
    // The clock of a server can be set back. A wait is never negative, as FSRS refuses that.
    const lastDay = before && before.lastDay > day ? before.lastDay : day;
    // Minutes after the answer was seen, no days of waiting were bridged from memory.
    const waited = before && !isSecondTry ? daysBetween(before.lastDay, lastDay) : 0;
    const state = scheduler.next_state(before?.state ?? null, waited, grades[result]);
    memories.set(questionId, { state, firstDay: before?.firstDay ?? day, lastDay, dueDay: addDays(lastDay, scheduler.next_interval(state.stability, waited)) });
  }
  return new Map(
    [...memories].map(([id, { state, firstDay, lastDay, dueDay }]) => {
      const seen = lastSeen.get(id) ?? lastDay;
      const comesBack = [dueDay, addDays(seen, 1)].sort().at(-1) ?? dueDay;
      const recall = scheduler.forgetting_curve(Math.max(0, daysBetween(lastDay, today)), state.stability);
      const isSeenToday = seen === today;
      return [id, { lastDay, isSeenToday, isReviewedToday: isSeenToday && firstDay < today, dueDay: comesBack, isDue: comesBack <= today, recall }];
    }),
  );
}

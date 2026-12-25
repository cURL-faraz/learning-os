import { fsrs, Rating, type FSRSState, type Grade } from "ts-fsrs";
import { addDays, dayIn, daysBetween, type LearnerDay } from "@/days";

// Pure: works out when questions are due from the answers alone, and stores nothing (ADR 12).

export interface PastAnswer {
  questionId: string;
  result: "got-it" | "partly" | "not-yet";
  answeredAt: Date;
}

export interface Schedule {
  /** The day of the latest answer. */
  lastDay: string;
  /** The day the question comes back, at least one after the latest answer. */
  dueDay: string;
  /** Answered today, and on an earlier day before that. */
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
  const dayOf = dayIn(timeZone);
  const memories = new Map<string, { state: FSRSState; firstDay: string; lastDay: string; dueDay: string }>();
  for (const { questionId, result, answeredAt } of answers) {
    const day = dayOf(answeredAt);
    const before = memories.get(questionId);
    // The clock of a server can be set back. A wait is never negative, as FSRS refuses that.
    const lastDay = before && before.lastDay > day ? before.lastDay : day;
    const waited = before ? daysBetween(before.lastDay, lastDay) : 0;
    const state = scheduler.next_state(before?.state ?? null, waited, grades[result]);
    memories.set(questionId, { state, firstDay: before?.firstDay ?? day, lastDay, dueDay: addDays(lastDay, scheduler.next_interval(state.stability, waited)) });
  }
  return new Map(
    [...memories].map(([id, { state, firstDay, lastDay, dueDay }]) => {
      const recall = scheduler.forgetting_curve(Math.max(0, daysBetween(lastDay, today)), state.stability);
      return [id, { lastDay, isReviewedToday: lastDay === today && firstDay < today, dueDay, isDue: dueDay <= today, recall }];
    }),
  );
}

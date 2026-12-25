import { dayIn } from "@/days";

export interface PastAnswer {
  questionId: string;
  result: "got-it" | "partly" | "not-yet";
  /** When it was given. Its day is the one that the schedule goes on from. */
  answeredAt: Date;
  /** When an answer from an interview was compared with the right one. Null or missing: when it was given. */
  comparedAt?: Date | null;
}

/** An answer among all answers to its question. */
export interface AnswerInOrder<One extends PastAnswer> {
  answer: One;
  /** The learner's day on which it was given. */
  day: string;
  /** The latest day of those before it. */
  lastDay: string | undefined;
  /** The learner had seen the question and its answer on that day already, so it says nothing about knowing it. */
  isSecondTry: boolean;
}

/**
 * The one place that says on which of the learner's days a question was seen: those on which it was answered, and those on
 * which an answer from an interview was compared. The answers are in the order they were given.
 */
export function seenIn<One extends PastAnswer>(answers: Iterable<One>, timeZone: string | undefined): { inOrder: AnswerInOrder<One>[]; /** By question. */ lastSeen: ReadonlyMap<string, string> } {
  const dayOf = dayIn(timeZone);
  const known = new Map<string, { lastDay: string; lastSeen: string; compared: Date[] }>();
  const inOrder = [...answers].map((answer): AnswerInOrder<One> => {
    const { questionId, answeredAt, comparedAt } = answer;
    const day = dayOf(answeredAt);
    const { lastDay, lastSeen = day, compared = [] } = known.get(questionId) ?? {};
    const isSecondTry = (lastDay !== undefined && lastDay >= day) || compared.some((moment) => moment <= answeredAt && dayOf(moment) === day);
    const seen = [lastSeen, day, ...(comparedAt ? [dayOf(comparedAt)] : [])].sort();
    known.set(questionId, { lastDay: lastDay !== undefined && lastDay > day ? lastDay : day, lastSeen: seen.at(-1) ?? day, compared: comparedAt ? [...compared, comparedAt] : compared });
    return { answer, day, lastDay, isSecondTry };
  });
  return { inOrder, lastSeen: new Map([...known].map(([id, { lastSeen }]) => [id, lastSeen])) };
}

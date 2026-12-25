import type { InterviewOffer } from "@/quiz";
import { whenIs } from "../time-zone";

type TooFew = Omit<Extract<InterviewOffer, { kind: "too-few" }>, "kind">;

/** Why there are not enough questions, and when that can change. */
export function describeTooFew({ ready, isLeftOut, nextDue }: TooFew, today: string): string {
  return [
    `It needs 3 questions, and ${ready === 0 ? "none is" : ready === 1 ? "only 1 is" : `only ${ready} are`} ready.`,
    "They come from lessons that are done and from earlier quizzes.",
    ...(isLeftOut ? ["Those you answered today, or that wait in a quiz or an interview, are left out."] : []),
    ...(nextDue ? [nextDue > today ? `The next question comes back ${whenIs(nextDue, today)}.` : "What is due now is on Review."] : []),
  ].join(" ");
}

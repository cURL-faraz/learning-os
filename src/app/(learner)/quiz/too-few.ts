import type { InterviewOffer } from "@/quiz";

type TooFew = Omit<Extract<InterviewOffer, { kind: "too-few" }>, "kind">;

/** Why there are not enough questions, and when there are. */
export function describeTooFew({ ready, isLeftOut, next }: TooFew): string {
  return [
    `It needs 3 questions, and ${ready === 0 ? "none is" : ready === 1 ? "only 1 is" : `only ${ready} are`} ready.`,
    "They come from lessons that are done and from earlier quizzes.",
    ...(isLeftOut ? ["Those you answered or compared today, or that wait in a quiz or an interview, are left out."] : []),
    ...(next === null ? [] : [next === "tomorrow" ? "Tomorrow there are enough." : "Finish what waits, and the day after there are enough."]),
  ].join(" ");
}

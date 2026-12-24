import type { TokenizerGoal } from "@/content";
import { count } from "@/words";
import { standingOf } from "./goal";
import { Spoken } from "../kit/spoken";

interface Props {
  goal: TokenizerGoal;
  startText: string;
  text: string;
  tokenCount: number;
}

/** Says that the learner reached the goal, or what is missing when they are close. */
export function GoalNote({ goal, startText, text, tokenCount }: Props) {
  const standing = standingOf(goal, startText, text, tokenCount);
  const reached = `Yes: ${count(tokenCount, "token")}`;
  return (
    <>
      <Spoken text={standing === "reached" ? `${reached}. ${goal.message}` : standing === "near" ? (goal.spaceHint ?? "") : ""} />
      {standing === "reached" && (
        <div className="border-result mb-3 border-l-4 pl-3">
          <p className="text-result flex items-center gap-2 text-lg font-semibold">
            <Tick />
            {reached}
          </p>
          <p dir="auto">{goal.message}</p>
        </div>
      )}
      {standing === "near" && <p dir="auto" className="border-edge mb-3 border-l-4 pl-3">{goal.spaceHint}</p>}
    </>
  );
}

export function Tick() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-4 shrink-0 fill-none stroke-current stroke-2">
      <path d="M1.5 6.5l3 3 6-7" />
    </svg>
  );
}

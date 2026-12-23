import type { TokenizerGoal } from "@/content";
import { startOf } from "./limit";

const withoutSpaces = (text: string) => text.replace(/\s/g, "");

/** How far a text is from the goal. It is near when only its spaces are not right yet, and the lesson has a hint for that. */
export function standingOf(goal: TokenizerGoal, startText: string, text: string, tokenCount: number): "reached" | "near" | undefined {
  if (text === startText || text === "") return undefined;
  // Of a long text only the start is counted.
  const isReached = goal.text === undefined ? tokenCount === goal.tokens && startOf(text) === text : text === goal.text;
  if (isReached) return "reached";
  const isNear = goal.spaceHint !== undefined && withoutSpaces(text) === withoutSpaces(goal.text ?? startText);
  return isNear ? "near" : undefined;
}

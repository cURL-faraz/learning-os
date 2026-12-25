import { z } from "zod";
import type { Question } from "@/content";
import { storable } from "@/text";

/**
 * Something does not fit the lesson as it is now. The lesson was edited while the learner had it open.
 */
export class LessonChangedError extends Error {}

export interface Answer {
  /** The chosen options, or the one text that was written. */
  response: string[];
  result: "got-it" | "partly" | "not-yet";
}

/** What can be answered to this question as it is now. */
function responseSchema(question: Question): z.ZodType<string[]> {
  if (question.kind === "short") return z.tuple([z.string().regex(/\S/).transform(storable)]);
  const option = z.enum(question.options);
  if (question.kind === "single") return z.tuple([option]);
  return z.array(option).min(1).refine((chosen) => new Set(chosen).size === chosen.length);
}

/** As it can be saved. Undefined when it does not fit the question, such as an option that is not there. */
export function readResponse(question: Question, response: unknown): string[] | undefined {
  return responseSchema(question).safeParse(response).data;
}

/** Compares chosen options with the answer. The learner judges a short answer. */
export function judge(question: Question, response: string[], selfRating?: Answer["result"]): Answer["result"] {
  if (question.kind === "short") {
    if (!selfRating) throw new LessonChangedError("A short answer needs the learner's own rating.");
    return selfRating;
  }
  const right = new Set(question.kind === "single" ? [question.answer] : question.answer);
  const isRight = right.size === response.length && response.every((option) => right.has(option));
  return isRight ? "got-it" : "not-yet";
}

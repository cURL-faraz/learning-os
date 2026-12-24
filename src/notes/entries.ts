import { readForeignMarkdown } from "@/content";
import { readText } from "@/text";
import type { CheatSheet } from "./sheet";

export type PartName = "Outcome" | "Key point" | "Highlight" | "Own notes" | "Question" | "Answer to review" | "Code" | "Your note";

/** One piece of a cheat sheet's text, with its place on the page. */
export interface NoteText {
  id: string;
  part: PartName;
  text: string;
}

/** As it is shown, without the signs of Markdown. */
export const plain = (html: string) => readText({ core: [{ kind: "text", html }], underTheHood: null }).text;

/** Everything on a cheat sheet that can be searched, in its order. */
export function textsOf({ outcome, keyPoints, highlights, ownNotes, questions, toReview, code }: CheatSheet): NoteText[] {
  const join = (...texts: (string | null | undefined)[]) => texts.filter(Boolean).join("\n");
  return [
    ...(outcome === null ? [] : [{ id: "outcome", part: "Outcome" as const, text: outcome }]),
    ...keyPoints.map((point) => ({ id: "key-points", part: "Key point" as const, text: plain(readForeignMarkdown(point).html) })),
    ...highlights.flatMap(({ entries }) => entries.map(({ id, quote }) => ({ id, part: "Highlight" as const, text: quote }))),
    ...(ownNotes.trim() ? [{ id: "own-notes", part: "Own notes" as const, text: plain(readForeignMarkdown(ownNotes).html) }] : []),
    ...questions.map(({ id, question, quote, ownAnswer, answer }) => ({
      id,
      part: "Question" as const,
      text: join(question, quote, ownAnswer, answer && plain(answer.html), ...(answer?.sources.map(({ title }) => title) ?? [])),
    })),
    ...toReview.map(({ id, prompt, response, answer, explanation }) => ({ id, part: "Answer to review" as const, text: join(prompt, ...response, ...answer, explanation) })),
    ...code.map(({ id, title, code }) => ({ id, part: "Code" as const, text: join(title, code) })),
  ];
}

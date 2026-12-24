import { isAnswered } from "../../../parked/parked-card";
import type { Parked } from "../parked/use-parked";
import { lookOf, nameOf, type Look } from "./looks";
import type { Marks } from "./use-marks";

/** A highlight, a stop mark or a parked question, as the marks of a lesson are listed. */
export interface Entry {
  id: string;
  /** Null when its text has changed. */
  step: number | null;
  look: Look;
  name: string;
  words: string;
  pick: (button: HTMLElement, isByKeyboard: boolean) => void;
}

/** All of them in the order of the lesson. A question about a whole step comes after the marks in it. */
export function entriesOf(marks: Marks, parked: Parked): Entry[] {
  const own = marks.marks.map((mark): { at: number; entry: Entry } => ({
    at: mark.place ? (mark.kind === "stop" ? mark.place.to : mark.place.from) : 0,
    entry: {
      id: mark.id,
      step: mark.place?.step ?? null,
      look: lookOf(mark),
      name: nameOf(mark),
      words: mark.quote,
      pick: (button, isByKeyboard) => {
        if (mark.place) marks.goToMark(mark, isByKeyboard);
        else marks.openMenu({ range: null, mark, rect: () => button.getBoundingClientRect(), opener: button, isByKeyboard });
      },
    },
  }));
  const questions = parked.questions.map((question): { at: number; entry: Entry } => ({
    at: question.range?.from ?? Infinity,
    entry: {
      id: question.id,
      step: question.step,
      look: isAnswered(question) ? "answered" : "question",
      name: isAnswered(question) ? "Question, answered" : "Question",
      words: question.question,
      pick: (button) => {
        marks.setListOpen(false);
        parked.goTo({ question }, button);
      },
    },
  }));
  const drafts = parked.drafts.map((placed): { at: number; entry: Entry } => ({
    at: placed.range?.from ?? Infinity,
    entry: {
      id: placed.draft.id,
      step: placed.step,
      look: "question",
      name: "Question, not parked yet",
      words: placed.draft.words,
      pick: (button) => {
        marks.setListOpen(false);
        parked.goTo({ draft: placed }, button);
      },
    },
  }));
  const orderOf = (step: number | null) => step ?? Infinity;
  return [...own, ...questions, ...drafts]
    .sort((a, b) => (a.entry.step === b.entry.step ? (a.at === b.at ? 0 : a.at - b.at) : orderOf(a.entry.step) - orderOf(b.entry.step)))
    .map(({ entry }) => entry);
}

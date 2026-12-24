"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Handoff, ParkedQuestion } from "@/questions";
import { quoteAt, readText, type Quote } from "@/text";
import { parkQuestion } from "../../../parked/actions";
import { placeOf, useDrafts, type About, type Draft } from "../../../parked/drafts";
import { openHandoff } from "../../../parked/handoff-note";
import type { Outcome, Sending } from "../../../parked/question-field";
import { readSelection, type Range } from "../marks/read-selection";
import { bringUp, paragraphs, type Marks } from "../marks/use-marks";
import type { StepView } from "../lesson-view";
import type { usePlace } from "../use-place";

/** Where a box is on the screen now, and what gets the focus back when it closes. */
interface Anchor {
  rect: () => DOMRect | undefined;
  back: HTMLElement | null;
}
export interface FieldBox extends Anchor {
  kind: "field";
  about: About;
  /** One of the drafts of this place. */
  draftId?: string | undefined;
  /** Null when the text it is about has changed. */
  step: number | null;
  range: Range | null;
  selected: globalThis.Range | null;
}
export interface CardsBox extends Anchor {
  kind: "cards";
  ids: string[];
  handoff?: Handoff;
  /** Opens the menu of the paragraph, whose place the questions take. */
  more?: (() => void) | undefined;
  moves: number;
}

interface Start {
  lesson: { id: string; title: string; steps: StepView[] };
  initial: ParkedQuestion[];
  place: ReturnType<typeof usePlace>;
  marks: Marks;
}
export type Parked = ReturnType<typeof useParked>;

/** Words not parked yet, with the place they are about in the lesson as it is now. */
export interface PlacedDraft extends Pick<ParkedQuestion, "step" | "range"> {
  draft: Draft;
  about: About;
}

/** Where letters are typed in, or pick something. Not a radio button or a box to tick. */
const typing = "input:not([type=radio], [type=checkbox], [type=button], [type=submit], [type=range]), textarea, select, [contenteditable], [role=textbox]";
/** Also with a Persian keyboard, where that key writes another letter. */
const isP = ({ key, code }: KeyboardEvent) => key.toLowerCase() === "p" || (code === "KeyP" && !/^[a-z]$/i.test(key));

const paragraphOf = (range: Range | null) =>
  range ? paragraphs().find(({ dataset }) => Number(dataset["from"]) <= range.from && range.from < Number(dataset["to"])) : undefined;

/** The focus goes back to what had it, or to the paragraph. */
function giveBack(box: FieldBox | CardsBox) {
  const back = box.back?.isConnected ? box.back : box.kind === "field" ? paragraphOf(box.range) : undefined;
  back?.focus({ preventScroll: true });
}

/** The same words in the step as it is now. The server finds them with more care once they are parked. */
function placeIn(steps: StepView[], { stepTitle, quote, before, after }: Quote): Pick<ParkedQuestion, "step" | "range"> {
  const index = steps.findIndex(({ title }) => title === stepTitle);
  const step = steps[index];
  if (!step) return { step: null, range: null };
  if (!quote) return { step: index, range: null };
  const at = readText(step).text.indexOf(before + quote + after);
  if (at < 0) return { step: null, range: null };
  const from = at + before.length;
  return { step: index, range: { from, to: from + quote.length } };
}

/** The learner's parked questions in an open lesson. */
export function useParked({ lesson, initial, place, marks }: Start) {
  const { step, moves, isSeen, waitFor } = place;
  const { id: lessonId, steps } = lesson;
  const title = steps[step]?.title ?? "";
  const [questions, setQuestions] = useState(initial);
  const [shown, setBox] = useState<FieldBox | CardsBox | null>(null);
  // The field stays when the step changes: the learner may look something up for it.
  const box = shown?.kind === "cards" && shown.moves !== moves ? null : shown;
  const isTyping = box?.kind === "field";

  const all = useDrafts();
  // The one in the open field is not listed: it would come and go with the first letter.
  const openPlace = box?.kind === "field" ? placeOf.park(box.about) : null;
  const drafts = useMemo(
    () =>
      all.flatMap((draft): PlacedDraft[] =>
        draft.about?.lessonId === lessonId && draft.place !== openPlace ? [{ draft, about: draft.about, ...placeIn(steps, draft.about.quote) }] : [],
      ),
    [all, lessonId, steps, openPlace],
  );

  const open = (range: Range | null, { rect, opener }: { rect?: () => DOMRect | undefined; opener?: HTMLElement | undefined } = {}) => {
    const active = document.activeElement;
    const isHere = active instanceof HTMLElement && active !== document.body && !active.closest("[popover]");
    const selection = window.getSelection();
    const selected = range && selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
    const quote = range ? quoteAt(title, marks.text.text, range.from, range.to) : { stepTitle: title, quote: "", before: "", after: "" };
    const about = { lessonId, lessonTitle: lesson.title, quote };
    marks.closeMenu();
    setBox({
      kind: "field",
      about,
      step,
      range,
      selected,
      back: opener ?? (isHere ? active : null),
      rect: () => {
        const own = (selected ?? undefined)?.getBoundingClientRect() ?? rect?.();
        return own?.width ? own : paragraphOf(range)?.getBoundingClientRect();
      },
    });
  };
  /** About what is selected, was just marked as Confusing or has the focus, or else about the step. */
  const openHere = (opener?: HTMLElement) => {
    if (isTyping || !isSeen) return;
    const selected = readSelection(marks.text.text) ?? marks.menu?.range;
    // The message that offers this shows.
    if (!selected && marks.news?.about) {
      open(marks.news.about, { opener: opener === document.activeElement ? opener : undefined });
      marks.clearNews();
      return;
    }
    const focused = document.activeElement?.closest<HTMLElement>("mark")?.dataset["marks"]?.split(" ")[0];
    const highlight = marks.here.find(({ id }) => id === focused)?.place;
    open(selected ?? (highlight ? { from: highlight.from, to: highlight.to } : null), {
      rect: marks.menu?.rect ?? (() => undefined),
      opener: opener === document.activeElement ? opener : marks.menu?.opener,
    });
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!isP(event) || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof Element && event.target.closest(typing)) return;
    if (isTyping || !isSeen) return;
    // Else the field starts with that letter.
    event.preventDefault();
    openHere();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => { onKey(event); };
    window.addEventListener("keydown", listen);
    return () => { window.removeEventListener("keydown", listen); };
  }, []);

  /** Nothing scrolls: the learner is where they were. What was typed in is kept. */
  const close = (isFocusBack = true) => {
    setBox(null);
    if (box && isFocusBack) giveBack(box);
  };
  const leaveField = (isKept: boolean) => {
    close();
    if (isKept) marks.say("Kept in this lesson’s marks.");
    const selection = window.getSelection();
    if (box?.kind !== "field" || !box.selected?.startContainer.isConnected || !selection) return;
    // On a phone the menu would stand right over what was just said.
    if (isKept) marks.setQuietRange(box.range);
    selection.removeAllRanges();
    selection.addRange(box.selected);
  };

  const park = async (words: string, { id, sent: before, isAsked }: Sending): Promise<Outcome> => {
    if (box?.kind !== "field") throw new Error("There is no field to park from.");
    const { about, step, range, back, rect } = box;
    const { quote } = about;
    const sent = parkQuestion({ lessonId, id, ...quote, question: words, sent: before, ask: isAsked });
    waitFor(sent);
    const { ref, handoff } = await sent;
    if (ref === null) return { kind: "taken" };
    const parked: ParkedQuestion = { id, ref, lessonId, ...quote, question: words, step, range, ownAnswer: null, answer: null };
    // It is there already when only the reply to an earlier try got lost.
    setQuestions((all) => (all.some((other) => other.id === id) ? all.map((other) => (other.id === id ? { ...other, question: words } : other)) : [...all, parked]));
    const next: CardsBox | null = handoff && { kind: "cards", ids: [id], handoff, moves, back: back ?? paragraphOf(range) ?? null, rect };
    if (handoff) openHandoff(handoff);
    // The learner may have opened something else meanwhile. That stays.
    setBox((now) => (now === box ? next : now));
    if (!next) {
      if (document.activeElement?.closest("[popover]")) giveBack(box);
      marks.say("Question parked.");
    }
    return { kind: "saved" };
  };

  const show = (ids: string[], button: HTMLElement, more?: () => void) => {
    marks.closeMenu();
    setBox({ kind: "cards", ids, more, moves, back: button, rect: () => button.getBoundingClientRect() });
  };
  const isShown = (some: ParkedQuestion[]) => box?.kind === "cards" && some.some(({ id }) => box.ids.includes(id));
  const toggle = (some: ParkedQuestion[], button: HTMLElement, more?: () => void) => {
    if (isShown(some)) close();
    else show(some.map(({ id }) => id), button, more);
  };

  /** The field with words that are not parked yet. */
  const showDraft = ({ draft, about, step, range }: PlacedDraft, back: HTMLElement) => {
    marks.closeMenu();
    setBox({ kind: "field", about, draftId: draft.id, step, range, selected: null, back, rect: () => back.getBoundingClientRect() });
  };
  type Target = { question: ParkedQuestion } | { draft: PlacedDraft };
  const arrive = (target: Target) => {
    const { range } = "draft" in target ? target.draft : target.question;
    const paragraph = paragraphOf(range);
    if ("draft" in target) {
      const element = paragraph ?? document.querySelector<HTMLElement>("main h2");
      if (element) showDraft(target.draft, bringUp(element));
      return;
    }
    const { id } = target.question;
    const element = range ? paragraph?.querySelector<HTMLElement>("[data-questions]") : document.querySelector<HTMLElement>(`[data-question="${id}"]`);
    if (element) show([id], bringUp(element));
  };
  const goingTo = useRef<Target>(undefined);
  const onArrival = useEffectEvent((target: Target) => { arrive(target); });
  useEffect(() => {
    if (goingTo.current) onArrival(goingTo.current);
    goingTo.current = undefined;
  }, [moves]);
  const goTo = (target: Target, button: HTMLElement) => {
    const { step: next } = "draft" in target ? target.draft : target.question;
    if (next === null) {
      if ("draft" in target) showDraft(target.draft, button);
      else show([target.question.id], button);
    } else if (next === step && isSeen) arrive(target);
    else {
      goingTo.current = target;
      place.goTo(next);
    }
  };

  const change = (id: string, next: Partial<ParkedQuestion> | null) => {
    setQuestions((all) => all.flatMap((question) => (question.id !== id ? question : next ? { ...question, ...next } : [])));
    if (next) return;
    if (box?.kind === "cards" && box.ids.includes(id) && box.ids.length === 1) giveBack(box);
    setBox((now) => {
      if (now?.kind !== "cards" || !now.ids.includes(id)) return now;
      const ids = now.ids.filter((other) => other !== id);
      return ids.length ? { ...now, ids } : null;
    });
    marks.say("Question removed.");
  };

  return {
    questions,
    /** For what goes wrong after its box is closed. */
    say: marks.say,
    here: questions.filter((question) => question.step === step),
    box,
    isTyping,
    drafts,
    open,
    openHere,
    close,
    leaveField,
    park,
    toggle,
    isShown,
    goTo,
    change,
    /** Makes leaving the lesson wait for it. */
    waitFor: useCallback((sent: Promise<unknown>) => { waitFor(sent); }, [waitFor]),
  };
}

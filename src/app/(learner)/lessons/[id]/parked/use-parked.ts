"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Handoff, ParkedQuestion } from "@/questions";
import { quoteAt, type Quote } from "@/text";
import { parkQuestion } from "../../../parked/actions";
import { openHandoff } from "../../../parked/handoff-note";
import { useDraft } from "../../../parked/use-draft";
import { readSelection, type Range } from "../marks/read-selection";
import { bringUp, paragraphs, type Marks } from "../marks/use-marks";
import type { usePlace } from "../use-place";

/** Where a box is on the screen now, and what gets the focus back when it closes. */
interface Anchor {
  rect: () => DOMRect | undefined;
  back: HTMLElement | null;
}
export interface FieldBox extends Anchor {
  kind: "field";
  /** The page makes the id, so trying again never parks a question twice. */
  id: string;
  quote: Quote;
  step: number;
  range: Range | null;
  /** What was typed in here before the learner left it. */
  start: string;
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
  lessonId: string;
  initial: ParkedQuestion[];
  /** Of the step that is shown. */
  title: string;
  place: ReturnType<typeof usePlace>;
  marks: Marks;
}
export type Parked = ReturnType<typeof useParked>;

const typing = "input, textarea, select, [contenteditable], [role=textbox]";
/** Also with a Persian keyboard, where that key writes another letter. */
const isP = ({ key, code }: KeyboardEvent) => key.toLowerCase() === "p" || (code === "KeyP" && !/^[a-z]$/i.test(key));

const paragraphOf = (range: Range | null) =>
  range ? paragraphs().find(({ dataset }) => Number(dataset["from"]) <= range.from && range.from < Number(dataset["to"])) : undefined;
const keyOf = ({ stepTitle }: Quote, range: Range | null) => `${stepTitle}\n${range ? `${range.from}-${range.to}` : ""}`;

/** The learner's parked questions in an open lesson. */
export function useParked({ lessonId, initial, title, place, marks }: Start) {
  const { step, moves, isSeen, waitFor, beforeOpenAgain } = place;
  const [questions, setQuestions] = useState(initial);
  const [shown, setBox] = useState<FieldBox | CardsBox | null>(null);
  // The field stays when the step changes, for something may be typed in.
  const box = shown?.kind === "cards" && shown.moves !== moves ? null : shown;
  const isTyping = box?.kind === "field";
  /** Left without saving, by the place they are about. */
  const left = useRef(new Map<string, { id: string; words: string }>());

  const router = useRouter();
  const draft = useDraft(() => { router.refresh(); });
  const { saveDraft } = draft;
  useEffect(() => beforeOpenAgain(saveDraft), [beforeOpenAgain, saveDraft]);

  const open = (range: Range | null, { rect, opener }: { rect?: () => DOMRect | undefined; opener?: HTMLElement | undefined } = {}) => {
    const active = document.activeElement;
    const isHere = active instanceof HTMLElement && active !== document.body && !active.closest("[popover]");
    const selection = window.getSelection();
    const selected = range && selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
    const quote = range ? quoteAt(title, marks.text.text, range.from, range.to) : { stepTitle: title, quote: "", before: "", after: "" };
    const before = left.current.get(keyOf(quote, range));
    marks.closeMenu();
    setBox({
      kind: "field",
      id: before?.id ?? crypto.randomUUID(),
      quote,
      step,
      range,
      start: before?.words ?? "",
      selected,
      back: opener ?? (isHere ? active : null),
      rect: () => {
        const own = (selected ?? undefined)?.getBoundingClientRect() ?? rect?.();
        return own?.width ? own : paragraphOf(range)?.getBoundingClientRect();
      },
    });
  };
  /** About what is selected or has the focus, or else about the step. */
  const openHere = (opener?: HTMLElement) => {
    if (isTyping || !isSeen) return;
    const focused = document.activeElement?.closest<HTMLElement>("mark")?.dataset["marks"]?.split(" ")[0];
    const highlight = marks.here.find(({ id }) => id === focused)?.place;
    open(readSelection(marks.text.text) ?? marks.menu?.range ?? (highlight ? { from: highlight.from, to: highlight.to } : null), {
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

  /** Nothing scrolls: the learner is where they were. */
  const close = (isFocusBack = true) => {
    draft.clear();
    setBox(null);
    if (!box || !isFocusBack) return;
    const back = box.back?.isConnected ? box.back : box.kind === "field" ? paragraphOf(box.range) : undefined;
    back?.focus({ preventScroll: true });
  };
  const leaveField = (words: string, isFocusBack = true) => {
    if (box?.kind !== "field") return;
    const key = keyOf(box.quote, box.range);
    if (words.trim()) left.current.set(key, { id: box.id, words });
    else left.current.delete(key);
    close(isFocusBack);
    const selection = window.getSelection();
    if (!isFocusBack || !box.selected?.startContainer.isConnected || !selection) return;
    selection.removeAllRanges();
    selection.addRange(box.selected);
  };

  const park = async (words: string, isAsked: boolean): Promise<boolean> => {
    if (box?.kind !== "field") return false;
    const { id, quote, range, back, rect } = box;
    const sent = parkQuestion({ lessonId, id, ...quote, question: words, ask: isAsked });
    waitFor(sent);
    const { ref, handoff } = await sent;
    const parked: ParkedQuestion = { id, ref, lessonId, ...quote, question: words, step: box.step, range, ownAnswer: null, answer: null };
    setQuestions((all) => [...all.filter((other) => other.id !== id), parked]);
    left.current.delete(keyOf(quote, range));
    close();
    if (handoff) {
      openHandoff(handoff);
      setBox({ kind: "cards", ids: [id], handoff, moves, back: back ?? paragraphOf(range) ?? null, rect });
    } else marks.say("Question parked.");
    return true;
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

  const arrive = (question: ParkedQuestion) => {
    const element = question.range
      ? paragraphOf(question.range)?.querySelector<HTMLElement>("[data-questions]")
      : document.querySelector<HTMLElement>(`[data-question="${question.id}"]`);
    if (element) show([question.id], bringUp(element));
  };
  const goingTo = useRef<ParkedQuestion>(undefined);
  const onArrival = useEffectEvent((question: ParkedQuestion) => { arrive(question); });
  useEffect(() => {
    if (goingTo.current) onArrival(goingTo.current);
    goingTo.current = undefined;
  }, [moves]);
  const goTo = (question: ParkedQuestion, button: HTMLElement) => {
    if (question.step === null) show([question.id], button);
    else if (question.step === step && isSeen) arrive(question);
    else {
      goingTo.current = question;
      place.goTo(question.step);
    }
  };

  const change = (id: string, next: ParkedQuestion | null) => {
    setQuestions((all) => all.flatMap((question) => (question.id !== id ? question : (next ?? []))));
    if (next) return;
    if (box?.kind === "cards" && box.ids.length > 1) setBox({ ...box, ids: box.ids.filter((other) => other !== id) });
    else close();
    marks.say("Question removed.");
  };

  return {
    questions,
    here: questions.filter((question) => question.step === step),
    box,
    isTyping,
    draft,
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

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Mark, MarkInput, Meaning } from "@/marks";
import { lastWords, quoteAt, readText, type Block } from "@/text";
import { saveMarks } from "../actions";
import type { StepView } from "../lesson-view";
import type { usePlace } from "../use-place";
import { meaningNames } from "./looks";
import { trimRange, type Range } from "./read-selection";

/** What the open menu is about. */
export interface MenuTarget {
  /** The text to highlight, or null for a mark whose text has changed. */
  range: Range | null;
  /** The paragraph whose own control was pressed. */
  block?: Block;
  mark?: Mark;
  /** All highlights on the piece that was pressed, also those under the one that shows. */
  stack?: Mark[];
  isSelection?: boolean;
  /** Where it is on the screen now. */
  rect: () => DOMRect | undefined;
  /** Gets the focus back. */
  opener?: HTMLElement;
  /** Opened with the keyboard, so the focus goes into it. */
  isByKeyboard?: boolean;
}

interface Start {
  lessonId: string;
  steps: StepView[];
  initial: Mark[];
  place: ReturnType<typeof usePlace>;
  /** The learner came to one step, not to go on where they stopped. */
  isVisit: boolean;
}

export type Marks = ReturnType<typeof useMarks>;

/** How much of the end of a paragraph a stop mark remembers. So it stays when the paragraph's start is edited. */
const stopLength = 80;

const orderOf = ({ kind, place }: Mark) => (place ? place.step * 1e7 + (kind === "stop" ? place.to : place.from) : Infinity);
/** The page's own places stay here: they count in the lesson as it was opened. */
const toSave = ({ id, stepTitle, quote, before, after, ...mark }: Mark): MarkInput => {
  const anchor = { id, stepTitle, quote, before, after };
  return mark.kind === "stop" ? { ...anchor, kind: "stop" } : { ...anchor, kind: "highlight", meaning: mark.meaning };
};

/** The paragraph that a stop mark stands after. */
export const isStopIn = ({ from, to }: Pick<Block, "from" | "to">, stop: Mark | undefined) =>
  Boolean(stop?.place && from < stop.place.to && stop.place.to <= to);

/** The learner's marks on an open lesson. A change shows at once and is saved behind it. */
export function useMarks({ lessonId, steps, initial, place, isVisit }: Start) {
  const { step, moves } = place;
  const [marks, setMarks] = useState(initial);
  const [menuAt, setMenu] = useState<{ target: MenuTarget; moves: number } | null>(null);
  /** Text that was selected again for the learner. The menu does not come up for it. */
  const [quietRange, setQuietRange] = useState<Range | null>(null);
  const movesNow = useRef(moves);
  useEffect(() => { movesNow.current = moves; }, [moves]);
  const [news, setNews] = useState<{ text: string; before: Mark[] | null; about?: Range | undefined; moves: number } | null>(null);
  const [isUnsaved, setUnsaved] = useState(false);
  const [isListOpen, setListOpen] = useState(false);

  const current = steps[step];
  const title = current?.title ?? "";
  const text = useMemo(() => (current ? readText(current) : { text: "", core: [], underTheHood: [] }), [current]);
  const stop = marks.find(({ kind }) => kind === "stop");
  // The server takes it away as well, when it saves the new place.
  if (stop?.place && !place.isVisit && step > stop.place.step) setMarks(marks.filter((mark) => mark !== stop));

  /** The marks that are not saved as they are here, each with its latest change. */
  const unsaved = useRef(new Map<string, symbol>());
  const latest = useRef(marks);
  useEffect(() => { latest.current = marks; }, [marks]);
  const { waitFor, beforeOpenAgain } = place;

  const send = (all: Mark[]): Promise<boolean> => {
    const sent = new Map(unsaved.current);
    const save = all.filter(({ id }) => sent.has(id)).map(toSave);
    const kept = new Set(save.map(({ id }) => id));
    const saved = saveMarks({ lessonId, save, remove: [...sent.keys()].filter((id) => !kept.has(id)) }).then(
      () => {
        for (const [id, change] of sent) if (unsaved.current.get(id) === change) unsaved.current.delete(id);
        if (!unsaved.current.size) setUnsaved(false);
        return true;
      },
      () => {
        setUnsaved(true);
        return false;
      },
    );
    waitFor(saved);
    return saved;
  };

  const change = (next: Mark[], said: string, { canUndo = true, about }: { canUndo?: boolean; about?: Range | undefined } = {}) => {
    const now = Symbol();
    for (const mark of next) if (!marks.includes(mark)) unsaved.current.set(mark.id, now);
    for (const { id } of marks) if (!next.some((mark) => mark.id === id)) unsaved.current.set(id, now);
    setMarks(next.toSorted((a, b) => (orderOf(a) === orderOf(b) ? 0 : orderOf(a) - orderOf(b))));
    setNews({ text: said, before: canUndo ? marks : null, about, moves });
    setMenu(null);
    void send(next);
  };

  const closeMenu = useCallback(() => { setMenu(null); }, []);
  const openMenu = useCallback((target: MenuTarget) => { setMenu({ target, moves }); }, [moves]);

  /** The highlight on exactly this text. */
  const highlightOn = ({ from, to }: Range) =>
    marks.find(({ kind, place }) => kind === "highlight" && place?.step === step && place.from === from && place.to === to);
  const highlight = (range: Range, meaning: Meaning) => {
    const old = highlightOn(range);
    const mark: Mark = old
      ? { ...old, kind: "highlight", meaning }
      : { id: crypto.randomUUID(), kind: "highlight", meaning, ...quoteAt(title, text.text, range.from, range.to), place: { step, ...range } };
    change([...marks.filter((other) => other !== old), mark], `Marked as ${meaningNames[meaning]}.`, { about: meaning === "confusing" ? range : undefined });
  };
  const stopAfter = (block: Block) => {
    const whole = trimRange(text.text, block);
    if (!whole) return;
    const range = { from: lastWords(text.text, whole, stopLength), to: whole.to };
    const mark: Mark = { id: crypto.randomUUID(), kind: "stop", ...quoteAt(title, text.text, range.from, range.to), place: { step, ...range } };
    change([...marks.filter(({ kind }) => kind !== "stop"), mark], "The lesson opens here next time.");
  };
  const remove = (gone: Mark) => {
    change(marks.filter((mark) => mark !== gone), gone.kind === "stop" ? "Stop mark removed." : "Highlight removed.");
  };

  /** Goes to a mark on this step. In a link a press follows the link, so there its menu opens at once. */
  const showMark = (mark: Mark, isByKeyboard: boolean) => {
    const element = reveal(mark);
    if (!element || !mark.place || mark.kind === "stop" || !piecesOf(mark.id).every((piece) => piece.closest("a"))) return;
    openMenu({ range: mark.place, mark, rect: () => element.getBoundingClientRect(), opener: element, isByKeyboard });
  };
  /** The mark to show once its step is there. An opened lesson starts at its stop mark. */
  const goingTo = useRef(isVisit || !stop ? undefined : { mark: stop, isByKeyboard: false });
  const arrive = useEffectEvent((mark: Mark, isByKeyboard: boolean) => { showMark(mark, isByKeyboard); });
  useEffect(() => {
    if (goingTo.current) arrive(goingTo.current.mark, goingTo.current.isByKeyboard);
    goingTo.current = undefined;
  }, [moves]);
  const goToMark = (mark: Mark, isByKeyboard: boolean) => {
    setListOpen(false);
    setMenu(null);
    if (!mark.place) return;
    if (mark.place.step === step && place.isSeen) {
      showMark(mark, isByKeyboard);
      return;
    }
    goingTo.current = { mark, isByKeyboard };
    place.goTo(mark.place.step);
  };

  // One more try on leaving, because nothing on the next screen asks for it.
  const router = useRouter();
  const sendLatest = useRef(send);
  useEffect(() => { sendLatest.current = send; });
  useEffect(
    () => () => {
      // Those still on their way are waited for by the place.
      if (unsaved.current.size) void sendLatest.current(latest.current).then(() => { router.refresh(); });
    },
    [router],
  );
  useEffect(
    () =>
      beforeOpenAgain(async () => {
        if (unsaved.current.size) await sendLatest.current(latest.current);
        return unsaved.current.size === 0;
      }),
    [beforeOpenAgain],
  );

  return {
    marks,
    stop: stop?.place?.step === step ? stop : undefined,
    here: marks.filter((mark) => mark.place?.step === step),
    text,
    menu: menuAt?.moves === moves ? menuAt.target : null,
    openMenu,
    closeMenu,
    quietRange,
    setQuietRange,
    highlightOn,
    highlight,
    stopAfter,
    remove,
    goToMark,
    isListOpen,
    setListOpen,
    news: news?.moves === moves ? news : null,
    /** Also for what comes late, when the learner is at another step. */
    say: (text: string) => { setNews({ text, before: null, moves: movesNow.current }); },
    clearNews: () => { setNews(null); },
    undo: () => { if (news?.before) change(news.before, "Undone.", { canUndo: false }); },
    isUnsaved,
    tryAgain: () => send(marks),
  };
}

export const paragraphs = () => [...document.querySelectorAll<HTMLElement>("[data-from]")];

const piecesOf = (id: string) => [...document.querySelectorAll<HTMLElement>(`mark[data-marks~="${id}"]`)];
/** The first piece of a highlight on the screen's step. */
export const pieceOf = (id: string) => piecesOf(id)[0];

/** Brings a mark of the step that is shown to the middle of the screen, and the focus to it. */
function reveal(mark: Mark): HTMLElement | undefined {
  const element =
    mark.kind === "highlight"
      ? pieceOf(mark.id)
      : paragraphs().find(({ dataset }) => isStopIn({ from: Number(dataset["from"]), to: Number(dataset["to"]) }, mark));
  return element && bringUp(element);
}

/** Opens the fold it is in, gives it the focus and brings it to the middle of the screen. */
export function bringUp(element: HTMLElement): HTMLElement {
  const fold = element.closest("details");
  if (fold) fold.open = true;
  element.focus({ preventScroll: true });
  holdInView(element);
  return element;
}

/** How long a scene above may take to load and push the text down. */
const settlingTime = 5000;
const ownMoves = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Keeps it in the middle of the screen while the page still grows, until the learner does anything. */
function holdInView(element: HTMLElement) {
  const show = () => { element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }); };
  show();
  // It also runs once by itself in the next frame, after the router has scrolled a new page to its top.
  const sizes = new ResizeObserver(show);
  sizes.observe(document.body);
  const letGo = () => {
    sizes.disconnect();
    window.clearTimeout(timer);
    for (const move of ownMoves) window.removeEventListener(move, letGo);
  };
  const timer = window.setTimeout(letGo, settlingTime);
  for (const move of ownMoves) window.addEventListener(move, letGo, { passive: true });
}

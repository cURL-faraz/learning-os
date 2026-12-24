"use client";

import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type { BoardControls, BoardPage } from "@/boards";

/** Where the bar with Previous and Next begins. */
export const barTop = () => document.querySelector("[data-bar]")?.getBoundingClientRect().top ?? window.innerHeight;

/** Whether at least half of it shows, or half a screen of something larger. */
function isInView(element: HTMLElement): boolean {
  const { top, bottom, height } = element.getBoundingClientRect();
  const room = barTop();
  return Math.min(bottom, room) - Math.max(top, 0) >= Math.min(height, room) / 2;
}

/** How far the page can scroll towards a place, measured from where it is now. */
function reachable(by: number): number {
  const { scrollHeight, clientHeight } = document.documentElement;
  return Math.min(Math.max(window.scrollY + by, 0), scrollHeight - clientHeight) - window.scrollY;
}

interface Shown {
  drawing: HTMLElement;
  words: HTMLElement;
}

/** The drawing is off the screen, or the words of its stage are behind the bar. */
const isHidden = ({ drawing, words }: Shown) => !isInView(drawing) || words.getBoundingClientRect().bottom > barTop() + 1;

/** As on a phone held sideways: the drawing and its words cannot both show whole. */
const isScreenTooLow = ({ drawing, words }: Shown) => words.getBoundingClientRect().bottom - drawing.getBoundingClientRect().top > barTop();

/**
 * How far to scroll so that the board starts at the top. Where its words would then be behind the bar,
 * they end at the bar instead, and the top of the drawing goes off the screen.
 */
function wayTo(place: HTMLElement, { words }: Shown): number {
  const toStart = place.getBoundingClientRect().top - parseFloat(getComputedStyle(place).scrollMarginTop);
  const { top, bottom } = words.getBoundingClientRect();
  // Words higher than the screen show their beginning.
  return reachable(Math.max(toStart, Math.min(bottom - barTop(), top)));
}

const bringUp = (element: HTMLElement) => { element.scrollIntoView({ block: "start", behavior: "instant" }); };

/** The step's board or scene, so that no stage and no scene passes unseen. */
export function useVisual(board: RefObject<BoardControls | null>) {
  const place = useRef<HTMLDivElement>(null);
  /** False while a scene still loads: there is nothing to see yet, and it grows when it comes. */
  const isReady = useRef(false);
  const wasSeen = useRef(false);
  /** A press has already found the board on the screen, or brought it there. */
  const wasBoardShown = useRef(false);
  /** The next press only brings the board to the screen, and the bar's button says so. */
  const [isBoardAway, setBoardAway] = useState(false);
  /** Where the learner was before the whole map took the lesson's width. */
  const placeBeforeMap = useRef<number>(undefined);

  const noteSeen = useCallback(() => {
    wasSeen.current ||= isReady.current && place.current !== null && isInView(place.current);
  }, []);
  const onReady = useCallback(() => {
    isReady.current = true;
    noteSeen();
  }, [noteSeen]);

  const shown = useCallback((): Shown | undefined => {
    const [drawing, words] = [board.current?.drawing(), board.current?.words()];
    return drawing && words ? { drawing, words } : undefined;
  }, [board]);

  /** Whether the next press has to bring the board back first. */
  const isAway = useCallback((): boolean => {
    const parts = shown();
    if (!place.current || !parts || !isHidden(parts)) return false;
    // There the learner has to scroll to see all of a stage. Each new one is brought to the screen anyway.
    if (wasBoardShown.current && isScreenTooLow(parts)) return false;
    // What cannot be brought any further must not hold the learner.
    return Math.abs(wayTo(place.current, parts)) > 1;
  }, [shown]);

  const showBoard = useCallback(() => {
    const parts = shown();
    if (place.current && parts) window.scrollBy({ top: wayTo(place.current, parts), behavior: "instant" });
  }, [shown]);

  const watch = useCallback((element: HTMLDivElement) => {
    place.current = element;
    isReady.current = false;
    wasSeen.current = false;
    wasBoardShown.current = false;
    placeBeforeMap.current = undefined;
    const observer = new IntersectionObserver(noteSeen, { threshold: Array.from({ length: 21 }, (_, index) => index / 20) });
    observer.observe(element);
    const noteAway = () => { setBoardAway(isAway()); };
    // What is above the board can grow as well, and so can the bar.
    const sizes = new ResizeObserver(noteAway);
    for (const part of [element, document.body, document.querySelector("[data-bar]")]) if (part) sizes.observe(part);
    window.addEventListener("scroll", noteAway, { passive: true });
    window.addEventListener("resize", noteAway);
    return () => {
      observer.disconnect();
      sizes.disconnect();
      window.removeEventListener("scroll", noteAway);
      window.removeEventListener("resize", noteAway);
      setBoardAway(false);
      place.current = null;
    };
  }, [noteSeen, isAway]);

  /**
   * True when the visual had to be brought to the screen first, so that the press which asked does no
   * more. A board has to show each time, a scene only once. While a scene loads, having it on the
   * screen is enough to go on.
   */
  const bringBack = useCallback((): boolean => {
    if (!place.current) return false;
    if (board.current) {
      const wasAway = isAway();
      if (wasAway) showBoard();
      wasBoardShown.current = true;
      return wasAway;
    }
    const isUnseen = !wasSeen.current && !isInView(place.current);
    if (isUnseen) bringUp(place.current);
    wasSeen.current ||= isReady.current;
    return isUnseen;
  }, [board, isAway, showBoard]);

  /** What a board asks of the page around it. */
  const page = useMemo((): BoardPage => ({
    bringBack,
    onMapOpening: () => {
      // Only there does the map change the lesson's columns, and with them every place on the page.
      placeBeforeMap.current = window.matchMedia("(min-width: 64rem)").matches ? window.scrollY : undefined;
    },
    onMapOpened: () => {
      if (placeBeforeMap.current !== undefined && place.current) bringUp(place.current);
    },
    onMapClosed: () => {
      if (placeBeforeMap.current !== undefined) window.scrollTo({ top: placeBeforeMap.current, behavior: "instant" });
      placeBeforeMap.current = undefined;
    },
    onStage: () => {
      const parts = shown();
      if (parts && (isHidden(parts) || parts.drawing.getBoundingClientRect().top < 0)) showBoard();
    },
  }), [bringBack, shown, showBoard]);

  return { watch, onReady, bringBack, page, isBoardAway };
}

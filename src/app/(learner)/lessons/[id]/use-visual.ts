"use client";

import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type { BoardControls, BoardPage } from "@/boards";

/** Where the bar with Previous and Next begins. */
const barTop = () => document.querySelector("[data-bar]")?.getBoundingClientRect().top ?? window.innerHeight;

/** Whether at least half of it shows, or half a screen of something larger. */
function isInView(element: HTMLElement): boolean {
  const { top, bottom, height } = element.getBoundingClientRect();
  const room = barTop();
  return Math.min(bottom, room) - Math.max(top, 0) >= Math.min(height, room) / 2;
}

/** Whether the page can scroll to bring it to the top. A screen may be too low for all of it, and must not hold the learner. */
function canComeUp(element: HTMLElement): boolean {
  const { scrollHeight, clientHeight } = document.documentElement;
  const wanted = window.scrollY + element.getBoundingClientRect().top - parseFloat(getComputedStyle(element).scrollMarginTop);
  return Math.abs(Math.min(Math.max(wanted, 0), scrollHeight - clientHeight) - window.scrollY) > 1;
}

const bringUp = (element: HTMLElement) => { element.scrollIntoView({ block: "start", behavior: "instant" }); };

/** The step's board or scene, so that no stage and no scene passes unseen. */
export function useVisual(board: RefObject<BoardControls | null>) {
  const place = useRef<HTMLDivElement>(null);
  /** False while a scene still loads: there is nothing to see yet, and it grows when it comes. */
  const isReady = useRef(false);
  const wasSeen = useRef(false);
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

  /** The drawing is off the screen, or the words of its stage are behind the bar. */
  const isAway = useCallback((): boolean => {
    const [drawing, words] = [board.current?.drawing(), board.current?.words()];
    if (!place.current || !drawing || !words) return false;
    const isHidden = !isInView(drawing) || words.getBoundingClientRect().bottom > barTop() + 1;
    return isHidden && canComeUp(place.current);
  }, [board]);

  const watch = useCallback((element: HTMLDivElement) => {
    place.current = element;
    isReady.current = false;
    wasSeen.current = false;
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
    const isHidden = board.current ? isAway() : !wasSeen.current && !isInView(place.current);
    if (isHidden) bringUp(place.current);
    wasSeen.current ||= isReady.current;
    return isHidden;
  }, [board, isAway]);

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
      const top = board.current?.drawing()?.getBoundingClientRect().top ?? 0;
      if (place.current && (isAway() || top < 0)) bringUp(place.current);
    },
  }), [board, bringBack, isAway]);

  return { watch, onReady, bringBack, page, isBoardAway };
}

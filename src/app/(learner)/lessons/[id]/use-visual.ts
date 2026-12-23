"use client";

import { useCallback, useRef, type RefObject } from "react";
import type { BoardControls } from "@/boards";

/** About as high as the bar with Previous and Next. */
const BAR = 80;

/** Whether at least half of it shows, or half a screen of something larger. */
function isInView(element: HTMLElement): boolean {
  const { top, bottom, height } = element.getBoundingClientRect();
  const room = window.innerHeight - BAR;
  return Math.min(bottom, room) - Math.max(top, 0) >= Math.min(height, room) / 2;
}

/** A scene that is still loading is only a line of text, and grows when it comes. */
const hasLoaded = (place: HTMLElement) => place.querySelector("section") !== null;

/** The step's board or scene, so that no stage and no scene passes unseen. */
export function useVisual(board: RefObject<BoardControls | null>) {
  const place = useRef<HTMLDivElement>(null);
  const wasSeen = useRef(false);

  const watch = useCallback((element: HTMLDivElement) => {
    place.current = element;
    wasSeen.current = false;
    const observer = new IntersectionObserver(
      () => {
        wasSeen.current ||= hasLoaded(element) && isInView(element);
      },
      { threshold: Array.from({ length: 21 }, (_, index) => index / 20) },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      place.current = null;
    };
  }, []);

  /**
   * True when the visual had to be brought to the screen first, so that the press which asked does no
   * more. A board has to show each time, anything else only once.
   */
  const bringBack = (): boolean => {
    if (!place.current) return false;
    const drawing = board.current?.drawing();
    const isHidden = drawing ? !isInView(drawing) : !wasSeen.current && !isInView(place.current);
    const top = drawing?.getBoundingClientRect().top ?? 0;
    // A board that shows only in part, or without its words, is moved up as well.
    if (isHidden || top < 0 || top > window.innerHeight * 0.3) place.current.scrollIntoView({ block: "start" });
    wasSeen.current = true;
    return isHidden;
  };
  return { watch, bringBack };
}

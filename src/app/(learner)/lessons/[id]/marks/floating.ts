"use client";

import { useLayoutEffect, type RefObject } from "react";
import { barTop } from "../use-visual";

const gap = 8;

/** Shows a box in the top layer: nothing on the page can cover it, and it moves nothing. It stays beside what it is about. */
export function useFloating(box: RefObject<HTMLElement | null>, rect: () => DOMRect | undefined) {
  // Before other effects: what is in a box that does not show yet cannot get the focus.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    if (!element.matches(":popover-open")) element.showPopover();
    const settle = () => { putBeside(element, rect()); };
    settle();
    // It grows with what is typed in, and a phone's keyboard makes the screen smaller.
    const size = new ResizeObserver(settle);
    size.observe(element);
    window.addEventListener("scroll", settle, { passive: true, capture: true });
    window.addEventListener("resize", settle);
    window.visualViewport?.addEventListener("resize", settle);
    window.visualViewport?.addEventListener("scroll", settle);
    return () => {
      size.disconnect();
      window.removeEventListener("scroll", settle, { capture: true });
      window.removeEventListener("resize", settle);
      window.visualViewport?.removeEventListener("resize", settle);
      window.visualViewport?.removeEventListener("scroll", settle);
    };
  }, [box, rect]);
}

/**
 * Above what it is about, or below when there is no room. On a phone it stands at the bottom instead,
 * away from the system's own menu, which is right at the selection. A box to type in stands at the top
 * there, where the keyboard never covers it.
 */
function putBeside(menu: HTMLElement, rect: DOMRect | undefined) {
  const { width, height } = menu.getBoundingClientRect();
  const floor = Math.min(barTop(), window.innerHeight) - gap - height;
  const middle = (window.innerWidth - width) / 2;
  let [left, top] = [middle, floor];
  if (window.matchMedia("(pointer: coarse), (width < 40rem)").matches) {
    if (menu.querySelector("textarea")) top = (window.visualViewport?.offsetTop ?? 0) + gap;
    else if (rect && rect.bottom > floor && rect.top < floor + height) top = Math.min(gap, floor);
  } else if (rect) {
    left = rect.left + (rect.width - width) / 2;
    top = rect.top - height - gap;
    if (top < gap) top = rect.bottom + gap;
  }
  menu.style.left = `${Math.max(Math.min(left, document.documentElement.clientWidth - width - gap), gap)}px`;
  menu.style.top = `${Math.max(Math.min(top, floor), gap)}px`;
}

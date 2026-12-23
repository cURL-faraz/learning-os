import { useRef, type TouchEvent } from "react";

/** In screen pixels; less is a tap or a slip of the finger. */
const least = 48;

interface Swipe {
  /** To the left, as one turns a page. */
  onForward: () => void;
  onBack: () => void;
}

/**
 * Handlers for a view that a finger also scrolls. A swipe counts only when the view could not scroll
 * further that way as the finger came down, so that scrolling to the edge changes nothing yet.
 */
export function useSwipe({ onForward, onBack }: Swipe) {
  const start = useRef<{ x: number; y: number; isAtStart: boolean; isAtEnd: boolean }>(undefined);
  const forget = () => { start.current = undefined; };
  return {
    onTouchStart: ({ touches, currentTarget: view }: TouchEvent<HTMLElement>) => {
      const touch = touches[0];
      // Two fingers make the page larger.
      if (!touch || touches.length > 1) {
        forget();
        return;
      }
      start.current = {
        x: touch.clientX,
        y: touch.clientY,
        isAtStart: view.scrollLeft <= 1,
        isAtEnd: view.scrollLeft + view.clientWidth >= view.scrollWidth - 1,
      };
    },
    onTouchEnd: ({ changedTouches }: TouchEvent<HTMLElement>) => {
      const [from, touch] = [start.current, changedTouches[0]];
      forget();
      // On a page made larger, one finger moves over the page.
      if (!from || !touch || (window.visualViewport?.scale ?? 1) > 1.01) return;
      const [x, y] = [touch.clientX - from.x, touch.clientY - from.y];
      if (Math.abs(x) < least || Math.abs(x) < 2 * Math.abs(y)) return;
      if (x < 0 && from.isAtEnd) onForward();
      else if (x > 0 && from.isAtStart) onBack();
    },
    onTouchCancel: forget,
  };
}

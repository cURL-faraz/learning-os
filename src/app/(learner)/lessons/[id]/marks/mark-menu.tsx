"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { barTop } from "../use-visual";
import { MarkIcon, meaningList, meaningNames } from "./looks";
import { readSelection, type Range } from "./read-selection";
import { isStopIn, pieceOf, type Marks, type MenuTarget } from "./use-marks";

const choice =
  "hover:bg-paper aria-pressed:bg-paper aria-pressed:border-focus flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-transparent px-3 transition-colors";
/** Lets the learner finish: a selection changes with each move of the finger or the mouse. */
const pause = 200;
const gap = 8;

/** Offers to mark the selected text, and shows the one menu for a paragraph, a highlight or a lost mark. */
export function MarkMenu({ marks }: { marks: Marks }) {
  const { menu, text, openMenu, closeMenu } = marks;

  const isMousePressed = useRef(false);
  /** What was selected already when the menu was opened. It leaves that menu alone; a new selection does not. */
  const old = useRef<Range | null>(null);
  const noteOld = useEffectEvent(() => { old.current = menu && !menu.isSelection ? readSelection(text.text) : null; });
  useEffect(() => { noteOld(); }, [menu]);
  const offer = useEffectEvent(() => {
    if (isMousePressed.current) return;
    const range = readSelection(text.text);
    if (range && range.from === old.current?.from && range.to === old.current.to) return;
    old.current = null;
    if (range) {
      const selected = window.getSelection()?.getRangeAt(0);
      openMenu({ range, isSelection: true, rect: () => selected?.getBoundingClientRect() });
    } else if (menu?.isSelection) closeMenu();
  });
  useEffect(() => {
    let timer = 0;
    const offerSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { offer(); }, pause);
    };
    const onPress = ({ pointerType }: PointerEvent) => { isMousePressed.current = pointerType === "mouse"; };
    const onRelease = () => {
      if (isMousePressed.current) offerSoon();
      isMousePressed.current = false;
    };
    document.addEventListener("selectionchange", offerSoon);
    window.addEventListener("pointerdown", onPress);
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onRelease);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", offerSoon);
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("pointercancel", onRelease);
    };
  }, []);

  return menu && <OpenMenu menu={menu} marks={marks} />;
}

function OpenMenu({ menu, marks }: { menu: MenuTarget; marks: Marks }) {
  const box = useRef<HTMLDivElement>(null);
  const { range, block, stack = [] } = menu;
  const mark = menu.mark ?? (range ? marks.highlightOn(range) : undefined);
  const isStop = block !== undefined && isStopIn(block, marks.stop);

  // The top layer: nothing on the page can cover it, and it moves nothing.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    if (!element.matches(":popover-open")) element.showPopover();
    const settle = () => { putBeside(element, menu.rect()); };
    settle();
    if (menu.isByKeyboard) element.querySelector<HTMLElement>("[data-first] button")?.focus();
    window.addEventListener("scroll", settle, { passive: true, capture: true });
    window.addEventListener("resize", settle);
    return () => {
      window.removeEventListener("scroll", settle, { capture: true });
      window.removeEventListener("resize", settle);
    };
  }, [menu]);

  const close = useEffectEvent(() => {
    if (box.current?.contains(document.activeElement)) menu.opener?.focus({ preventScroll: true });
    marks.closeMenu();
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    // A selection closes it by itself, when it goes.
    const onPress = ({ target }: PointerEvent) => {
      if (!menu.isSelection && target instanceof Node && !box.current?.contains(target) && !menu.opener?.contains(target)) marks.closeMenu();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
    };
  }, [menu, marks]);

  /** Does it, and gives the focus back when it was in here. The highlight's own elements are new by then. */
  const choose = (action: () => void) => {
    const hadFocus = box.current?.contains(document.activeElement);
    const paragraph = menu.opener?.closest("[data-from]");
    window.getSelection()?.removeAllRanges();
    action();
    if (!hadFocus) return;
    requestAnimationFrame(() => {
      const piece = mark && !block ? pieceOf(mark.id) : undefined;
      const opener = menu.opener?.isConnected ? menu.opener : paragraph?.querySelector<HTMLElement>("button");
      (piece ?? opener)?.focus({ preventScroll: true });
    });
  };

  const showNext = () => {
    const next = stack[(stack.findIndex(({ id }) => id === mark?.id) + 1) % stack.length];
    if (next?.place) marks.openMenu({ ...menu, mark: next, range: next.place, isByKeyboard: box.current?.contains(document.activeElement) ?? false });
  };

  const what = range === null ? "Mark whose text has changed" : block ? "Mark this paragraph" : mark ? "Change this highlight" : "Highlight the selected text";
  return (
    <div
      ref={box}
      popover="manual"
      role="dialog"
      aria-label={what}
      // Keeps the selection, and the phone's own menu with it, while a button is pressed.
      onMouseDown={(event) => { event.preventDefault(); }}
      onBlur={({ relatedTarget, currentTarget }) => {
        if (relatedTarget instanceof Node && !currentTarget.contains(relatedTarget) && relatedTarget !== menu.opener) marks.closeMenu();
      }}
      className="bg-surface border-edge text-ink fixed inset-auto m-0 max-w-[calc(100vw-1rem)] rounded-xl border p-1 shadow-lg select-none"
    >
      {range === null && mark && (
        <div className="max-w-[22rem] px-3 py-2">
          <p>The text of this mark has changed:</p>
          <blockquote dir="auto" className="text-muted mt-1 line-clamp-4">{mark.quote}</blockquote>
        </div>
      )}
      {stack.length > 1 && mark && (
        <div className="flex max-w-[26rem] flex-wrap items-center">
          <blockquote dir="auto" className="text-muted line-clamp-2 min-w-0 flex-1 basis-40 px-3">{mark.quote}</blockquote>
          <button type="button" onClick={showNext} className={choice}>Other highlight here</button>
        </div>
      )}
      <div data-first className="flex flex-wrap items-center">
        {range !== null &&
          meaningList.map((meaning) => (
            <button
              key={meaning}
              type="button"
              aria-pressed={mark?.kind === "highlight" && mark.meaning === meaning}
              onClick={() => { choose(() => { marks.highlight(range, meaning); }); }}
              className={choice}
            >
              <MarkIcon look={meaning} />
              {meaningNames[meaning]}
            </button>
          ))}
        {mark && (
          <button type="button" onClick={() => { choose(() => { marks.remove(mark); }); }} className={choice}>
            {block ? "Remove highlight" : "Remove"}
          </button>
        )}
        {block && (
          <button
            type="button"
            aria-pressed={isStop}
            onClick={() => { choose(() => { if (isStop && marks.stop) marks.remove(marks.stop); else marks.stopAfter(block); }); }}
            className={choice}
          >
            <MarkIcon look="stop" />
            I stopped here
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Above what it is about, or below when there is no room. On a phone it stands at the bottom instead,
 * away from the system's own menu, which is right at the selection.
 */
function putBeside(menu: HTMLElement, rect: DOMRect | undefined) {
  const { width, height } = menu.getBoundingClientRect();
  const floor = Math.min(barTop(), window.innerHeight) - gap - height;
  const middle = (window.innerWidth - width) / 2;
  let [left, top] = [middle, floor];
  if (window.matchMedia("(pointer: coarse), (width < 40rem)").matches) {
    if (rect && rect.bottom > floor && rect.top < floor + height) top = Math.min(gap, floor);
  } else if (rect) {
    left = rect.left + (rect.width - width) / 2;
    top = rect.top - height - gap;
    if (top < gap) top = rect.bottom + gap;
  }
  menu.style.left = `${Math.max(Math.min(left, document.documentElement.clientWidth - width - gap), gap)}px`;
  menu.style.top = `${Math.max(Math.min(top, floor), gap)}px`;
}

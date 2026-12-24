"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import type { Parked } from "../parked/use-parked";
import { useFloating } from "./floating";
import { MarkIcon, meaningList, meaningNames } from "./looks";
import { readSelection, type Range } from "./read-selection";
import { isStopIn, pieceOf, type Marks, type MenuTarget } from "./use-marks";

const choice =
  "hover:bg-paper aria-pressed:bg-paper aria-pressed:border-focus flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-transparent px-3 transition-colors";
/** Lets the learner finish: a selection changes with each move of the finger or the mouse. */
const pause = 200;

/** Offers to mark the selected text, and shows the one menu for a paragraph, a highlight or a lost mark. */
export function MarkMenu({ marks, parked }: { marks: Marks; parked: Parked }) {
  const { menu, text, openMenu, closeMenu } = marks;

  const isMousePressed = useRef(false);
  /** What was selected already when the menu was opened. It leaves that menu alone; a new selection does not. */
  const old = useRef<Range | null>(null);
  const noteOld = useEffectEvent(() => { old.current = menu && !menu.isSelection ? readSelection(text.text) : null; });
  useEffect(() => { noteOld(); }, [menu]);
  const offer = useEffectEvent(() => {
    // While the learner types a question, nothing comes over it.
    if (isMousePressed.current || parked.isTyping) return;
    const range = readSelection(text.text);
    if (range && range.from === old.current?.from && range.to === old.current.to) return;
    old.current = null;
    if (range && range.from === marks.quietRange?.from && range.to === marks.quietRange.to) return;
    marks.setQuietRange(null);
    if (range) {
      const selected = window.getSelection()?.getRangeAt(0);
      openMenu({ range, isSelection: true, rect: () => selected?.getBoundingClientRect() });
    } else if (menu?.isSelection) closeMenu();
  });
  // What the learner selects from here on is their own, also when it is the same text.
  const endQuiet = useEffectEvent(() => { marks.setQuietRange(null); });
  useEffect(() => {
    let timer = 0;
    const offerSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { offer(); }, pause);
    };
    const onPress = ({ pointerType }: PointerEvent) => {
      isMousePressed.current = pointerType === "mouse";
      endQuiet();
    };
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

  return menu && <OpenMenu menu={menu} marks={marks} parked={parked} />;
}

function OpenMenu({ menu, marks, parked }: { menu: MenuTarget; marks: Marks; parked: Parked }) {
  const box = useRef<HTMLDivElement>(null);
  const { range, block, stack = [] } = menu;
  const mark = menu.mark ?? (range ? marks.highlightOn(range) : undefined);
  const isStop = block !== undefined && isStopIn(block, marks.stop);

  useFloating(box, menu.rect);
  useEffect(() => {
    if (menu.isByKeyboard) box.current?.querySelector<HTMLElement>("[data-first] button")?.focus();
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
        {range !== null && (
          <button type="button" onClick={() => { parked.open(range, { rect: menu.rect, opener: menu.opener }); }} className={choice}>
            <MarkIcon look="question" />
            Park a question
          </button>
        )}
      </div>
    </div>
  );
}

"use client";

import type { Mark } from "@/marks";
import { MarkIcon, lookOf, nameOf } from "./looks";
import type { Marks } from "./use-marks";

const shorten = (quote: string) => (quote.length > 90 ? `${quote.slice(0, 90)}…` : quote);
const labelOf = (mark: Mark) =>
  mark.place ? `${nameOf(mark)}, step ${mark.place.step + 1}: ${shorten(mark.quote)}` : `${nameOf(mark)}, its text has changed: ${shorten(mark.quote)}`;

function pick(marks: Marks, mark: Mark, button: HTMLElement, isByKeyboard: boolean) {
  if (mark.place) marks.goToMark(mark, isByKeyboard);
  else marks.openMenu({ range: null, mark, rect: () => button.getBoundingClientRect(), opener: button, isByKeyboard });
}

/** Beside the lesson, for a mouse: the steps from top to bottom in the margin, with the marks that are in each. */
export function MarkMap({ marks, titles, step }: { marks: Marks; titles: string[]; step: number }) {
  if (!marks.marks.length) return null;
  const lost = marks.marks.filter(({ place }) => !place);
  const show = (mark: Mark) => (
    <button
      key={mark.id}
      type="button"
      aria-label={labelOf(mark)}
      title={labelOf(mark)}
      onClick={({ currentTarget, detail }) => { pick(marks, mark, currentTarget, detail === 0); }}
      className={`hover:bg-surface grid size-7 cursor-pointer place-items-center rounded transition-colors ${mark.place ? "" : "border-edge border border-dashed"}`}
    >
      <MarkIcon look={lookOf(mark)} />
    </button>
  );
  return (
    // Beside the lesson, in the page's own margin, so it takes no room.
    <div className="pointer-events-none absolute inset-y-0 -left-8 w-8 hidden sm:pointer-fine:block">
      <nav aria-label="Marks" className="pointer-events-auto sticky top-4 max-h-[calc(100dvh-8rem)] overflow-y-auto [scrollbar-width:none]">
        <ol className="grid justify-items-center gap-0.5 py-1">
          {titles.map((title, index) => {
            const own = marks.marks.filter(({ place }) => place?.step === index);
            const isHere = index === step;
            return (
              <li key={title} className="grid justify-items-center">
                {own.length > 0 ? (
                  <span aria-hidden="true" className={`text-sm leading-5 tabular-nums ${isHere ? "font-semibold" : "text-muted"}`}>{index + 1}</span>
                ) : (
                  <span aria-hidden="true" className={`my-1 h-0.5 w-3 ${isHere ? "bg-ink" : "bg-edge"}`} />
                )}
                {own.map(show)}
              </li>
            );
          })}
          {lost.length > 0 && <li className="border-line mt-1 grid justify-items-center gap-1 border-t pt-2">{lost.map(show)}</li>}
        </ol>
      </nav>
    </div>
  );
}

const listId = "marks-list";

/** On a phone and on every touch screen, in place of the map: the margin has no room for a finger. It is there without marks too, so the first one moves nothing. */
export function MarkListButton({ marks }: { marks: Marks }) {
  return (
    <button
      type="button"
      aria-expanded={marks.isListOpen}
      aria-controls={listId}
      onClick={() => { marks.setListOpen(!marks.isListOpen); }}
      className="hover:text-focus min-h-11 min-w-19 shrink-0 text-end cursor-pointer rounded transition-colors sm:pointer-fine:hidden"
    >
      Marks{marks.marks.length > 0 && ` ${marks.marks.length}`}
    </button>
  );
}

export function MarkList({ marks }: { marks: Marks }) {
  return (
    <div id={listId} hidden={!marks.isListOpen} className="bg-surface border-line order-1 w-full rounded-xl border p-2 sm:pointer-fine:hidden">
      {marks.isListOpen && marks.marks.length === 0 && <p className="text-muted px-3 py-2">No marks yet. Select some text, or press the dots beside a paragraph.</p>}
      <ul>
        {(marks.isListOpen ? marks.marks : []).map((mark) => (
          <li key={mark.id}>
            <button
              type="button"
              onClick={({ currentTarget, detail }) => { pick(marks, mark, currentTarget, detail === 0); }}
              className="hover:bg-paper flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-2 text-left"
            >
              <span className="mt-1"><MarkIcon look={lookOf(mark)} /></span>
              <span className="min-w-0">
                <span className="text-muted block text-sm">
                  {nameOf(mark)}, {mark.place ? `step ${mark.place.step + 1}` : "its text has changed"}
                </span>
                <span dir="auto" className="line-clamp-2">{mark.quote}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

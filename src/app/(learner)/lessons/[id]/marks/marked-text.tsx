"use client";

import type { KeyboardEvent, MouseEvent } from "react";
import { markHtml, type Block } from "@/text";
import { count } from "@/words";
import { isAnswered } from "../../../parked/parked-card";
import type { Parked } from "../parked/use-parked";
import { Prose } from "../prose";
import { MarkIcon, meaningNames } from "./looks";
import { trimRange } from "./read-selection";
import { isStopIn, type Marks } from "./use-marks";

/** The lesson's own text, with the learner's marks on it and a control beside each paragraph. */
export function MarkedText({ blocks, marks, parked }: { blocks: Block[]; marks: Marks; parked: Parked }) {
  return (
    // On a phone or a tablet the controls need a little room beside the text. It is always there, so nothing moves.
    <div className="prose max-sm:pe-6 pointer-coarse:pe-6">
      {blocks.map((block) => (
        <Paragraph key={block.from} block={block} marks={marks} parked={parked} />
      ))}
    </div>
  );
}

function Paragraph({ block, marks, parked }: { block: Block; marks: Marks; parked: Parked }) {
  const highlights = marks.here.flatMap((mark) =>
    mark.kind === "highlight" && mark.place ? [{ id: mark.id, from: mark.place.from, to: mark.place.to, look: mark.meaning, label: meaningNames[mark.meaning] }] : [],
  );

  const openHighlight = (piece: HTMLElement, isByKeyboard: boolean) => {
    // The first name is the one of the highlight that shows.
    const stack = (piece.dataset["marks"] ?? "").split(" ").flatMap((name) => marks.here.find(({ id }) => id === name) ?? []);
    const [mark] = stack;
    if (mark?.place) marks.openMenu({ range: mark.place, mark, stack, rect: () => piece.getBoundingClientRect(), opener: piece, isByKeyboard });
  };
  const onClick = ({ target, detail }: MouseEvent) => {
    // The second press of a double click selects a word. That has a menu of its own.
    if (detail > 1) marks.closeMenu();
    if (detail > 1 || !(target instanceof Element) || target.closest("a") || window.getSelection()?.isCollapsed === false) return;
    const piece = target.closest("mark");
    if (piece) openHighlight(piece, detail === 0);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches("mark") || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    openHighlight(event.target, true);
  };

  const whole = trimRange(marks.text.text, block);
  const hasControl = whole !== null && !/^<h\d/.test(block.html);
  const isStop = isStopIn(block, marks.stop);
  const isOpen = marks.menu?.block === block;
  const text = block.text.trim().replace(/\s+/g, " ");
  const start = text.length > 40 ? `${text.slice(0, 40)}…` : text;
  const openMenu = (button: HTMLElement, isByKeyboard: boolean) => {
    if (whole) marks.openMenu({ range: whole, block, rect: () => button.getBoundingClientRect(), opener: button, isByKeyboard });
  };
  // Its questions take the place of the dots, so they need no room of their own. The menu is one press further then.
  const questions = parked.here.filter(({ range }) => range && block.from <= range.from && range.from < block.to);
  const isAsked = questions.length > 0;
  const areAnswered = questions.every(isAnswered);
  return (
    <div data-from={block.from} data-to={block.to} tabIndex={-1} className="relative outline-none" onClick={onClick} onKeyDown={onKeyDown}>
      <Prose html={markHtml(block, highlights)} />
      {isStop && (
        <>
          <span className="sr-only select-none">You stopped here.</span>
          <span aria-hidden="true" className="border-focus pointer-events-none absolute inset-x-0 -bottom-2.25 border-t-2 border-dashed" />
          <span aria-hidden="true" data-gutter className="pointer-events-none absolute -right-5 -bottom-4 sm:-right-6"><MarkIcon look="stop" /></span>
        </>
      )}
      {(hasControl || isAsked) && (
        <button
          type="button"
          data-gutter
          data-questions={isAsked || undefined}
          title={isAsked ? "Your questions" : "Mark this paragraph"}
          aria-label={isAsked ? `${count(questions.length, "question")}${areAnswered ? ", answered," : ""} about “${start}”` : `Mark the paragraph “${start}”`}
          aria-haspopup="dialog"
          aria-expanded={isOpen || (isAsked && parked.isShown(questions))}
          onClick={({ currentTarget, detail }) => {
            const isByKeyboard = detail === 0;
            if (isOpen) marks.closeMenu();
            else if (isAsked) parked.toggle(questions, currentTarget, hasControl ? () => { openMenu(currentTarget, isByKeyboard); } : undefined);
            else openMenu(currentTarget, isByKeyboard);
          }}
          className="text-edge hover:text-focus aria-expanded:text-focus absolute -top-2 -right-11 grid size-11 cursor-pointer place-items-center rounded-lg transition-colors select-none sm:pointer-fine:-top-0.5 sm:pointer-fine:-right-8 sm:pointer-fine:size-8"
        >
          {isAsked ? (
            <MarkIcon look={areAnswered ? "answered" : "question"} />
          ) : (
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-current">
              <circle cx="8" cy="3" r="1.4" />
              <circle cx="8" cy="8" r="1.4" />
              <circle cx="8" cy="13" r="1.4" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

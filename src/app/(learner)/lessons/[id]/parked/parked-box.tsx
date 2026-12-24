"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { placeOf } from "../../../parked/drafts";
import { longestQuestion } from "../../../parked/limits";
import { ParkedCard } from "../../../parked/parked-card";
import { QuestionField } from "../../../parked/question-field";
import { useFloating } from "../marks/floating";
import type { CardsBox, FieldBox, Parked } from "./use-parked";

interface Props {
  parked: Parked;
  askName: string | null;
}

/** The small box over the lesson: a field to park a question, or the questions that are parked there. */
export function ParkedBox({ parked, askName }: Props) {
  const { box } = parked;
  return box && <OpenBox key={box.kind === "field" ? `${placeOf.park(box.about)}${box.draftId ?? ""}` : box.ids[0]} box={box} parked={parked} askName={askName} />;
}

function OpenBox({ box, parked, askName }: Props & { box: FieldBox | CardsBox }) {
  const element = useRef<HTMLDivElement>(null);
  useFloating(element, box.rect);
  const isField = box.kind === "field";
  // The field takes the focus itself.
  useEffect(() => {
    if (!isField) element.current?.focus({ preventScroll: true });
  }, [isField]);

  const { close } = parked;
  /** A press on the page to look something up leaves it open, and nothing is lost when it closes. */
  const isTypedIn = () => element.current?.querySelector("[data-typed]") instanceof HTMLElement;
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) close();
  });
  const onOutside = useEffectEvent((target: EventTarget | null) => {
    if (target instanceof Node && !element.current?.contains(target) && !box.back?.contains(target) && !isTypedIn()) close(false);
  });
  useEffect(() => {
    const keys = (event: KeyboardEvent) => { onKey(event); };
    const presses = ({ target }: PointerEvent) => { onOutside(target); };
    window.addEventListener("keydown", keys);
    window.addEventListener("pointerdown", presses);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("pointerdown", presses);
    };
  }, []);

  const cards = isField ? [] : box.ids.flatMap((id) => parked.questions.find((question) => question.id === id) ?? []);
  const { quote } = isField ? box.about.quote : { quote: "" };
  return (
    <div
      ref={element}
      popover="manual"
      role="dialog"
      tabIndex={-1}
      aria-label={isField ? "Park a question" : cards.length > 1 ? "Your questions" : "Your question"}
      onBlur={({ relatedTarget }) => { if (relatedTarget) onLeaving(relatedTarget); }}
      className="bg-surface border-edge text-ink fixed inset-auto m-0 max-h-[min(36rem,calc(100dvh-7rem))] w-[min(27rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border p-4 shadow-lg outline-none"
    >
      {isField ? (
        <div className="grid grid-cols-1 gap-3">
          {quote ? (
            <blockquote dir="auto" className="text-muted border-line line-clamp-2 border-s-2 ps-3">{quote}</blockquote>
          ) : (
            <p className="text-muted">About this step</p>
          )}
          <QuestionField
            label="Your question"
            place={placeOf.park(box.about)}
            draftId={box.draftId}
            about={box.about}
            longest={longestQuestion}
            saveLabel="Park it"
            askName={askName}
            onSave={parked.park}
            onLeave={parked.leaveField}
            onLateFailure={() => { parked.say("Your question could not be saved. Its words are kept in this lesson’s marks."); }}
          />
        </div>
      ) : (
        <div className="group/cards grid grid-cols-1 gap-5">
          {cards.map((question) => (
            <ParkedCard
              key={question.id}
              question={question}
              askName={askName}
              handoff={box.handoff}
              onChange={(next) => { parked.change(question.id, next); }}
              onSend={parked.waitFor}
              onLateFailure={parked.say}
              isInBox
              onClose={box.handoff && (() => { close(); })}
            />
          ))}
          {!box.handoff && (
            <div className={`border-line flex-wrap justify-between gap-2 border-t pt-2 flex ${box.more ? "" : "group-has-[form]/cards:hidden"}`}>
              {box.more ? (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    box.more?.();
                  }}
                  className="hover:text-focus min-h-11 cursor-pointer rounded px-1 transition-colors"
                >
                  Mark this paragraph
                </button>
              ) : (
                <span />
              )}
              {/* An open field has its own way out, which keeps the words as well. */}
              <button type="button" onClick={() => { close(); }} className="group-has-[form]/cards:hidden hover:text-focus min-h-11 min-w-11 cursor-pointer rounded px-1 transition-colors">Close</button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  function onLeaving(to: EventTarget) {
    if (to instanceof Node && !element.current?.contains(to) && !isTypedIn()) close(false);
  }
}

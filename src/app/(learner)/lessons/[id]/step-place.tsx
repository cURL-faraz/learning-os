"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PrimaryLink } from "@/ui";
import { savePlace } from "./actions";

interface StepPlaceProps {
  lessonId: string;
  titles: string[];
  initial: number;
  /** The last step of a part session, or null when the session is the rest of the lesson. */
  sessionEnd: number | null;
}

/** Replaced by ticket 6. Moves through the titles of a lesson's steps and saves the place. */
export function StepPlace({ lessonId, initial, ...now }: StepPlaceProps) {
  // The lesson as it was opened. A later copy may have other steps, and `step` counts in this one.
  const [{ titles, sessionEnd }] = useState(now);
  // After the last step of a part session, the place is the next step, which is not shown yet.
  const [{ step, isSeen }, setPlace] = useState({ step: initial, isSeen: true });
  const [isPart, setPart] = useState(sessionEnd !== null);
  const [isUnsaved, setUnsaved] = useState(false);
  const title = titles[step] ?? "";

  const message = useRef<HTMLDivElement>(null);
  const goOn = () => {
    const isOver = isPart && step === sessionEnd;
    setPlace({ step: step + 1, isSeen: !isOver });
    // The button that was pressed goes away.
    if (isOver) message.current?.focus();
  };
  const keepGoing = () => {
    setPart(false);
    setPlace({ step, isSeen: true });
    message.current?.focus();
  };

  const router = useRouter();
  const isOpening = useRef(true);
  const saving = useRef(Promise.resolve());

  useEffect(() => {
    let isCurrent = true;
    saving.current = savePlace({ lessonId, step: { index: step, title, isSeen }, isOpening: isOpening.current }).then(
      () => {
        isOpening.current = false;
        if (isCurrent) setUnsaved(false);
      },
      () => {
        if (isCurrent) setUnsaved(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [lessonId, step, title, isSeen]);

  // On leaving: the next screen may have been read before the last step was saved, and the copy of this
  // page that the browser keeps still starts at the step it was opened with.
  useEffect(
    () => () => {
      void saving.current.then(() => { router.refresh(); });
    },
    [router],
  );

  return (
    <>
      <div ref={message} tabIndex={-1} aria-live="polite" className="mt-6 outline-none">
        {isSeen ? (
          <>
            <p className="text-muted">
              Step {step + 1} of {titles.length}
            </p>
            <p className="mt-1 text-xl font-semibold">{title}</p>
          </>
        ) : (
          <>
            <p className="text-xl font-semibold">This session ends here.</p>
            <p className="text-muted mt-1">
              Next time you start at step {step + 1} of {titles.length}.
            </p>
          </>
        )}
      </div>
      {isSeen ? (
        <div className="mt-8 flex gap-3">
          <StepButton isOff={step === 0} onPress={() => { setPlace({ step: step - 1, isSeen: true }); }}>Previous</StepButton>
          <StepButton isOff={step >= titles.length - 1} onPress={goOn}>Next</StepButton>
        </div>
      ) : (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
          <StepButton onPress={keepGoing}>Keep going</StepButton>
        </div>
      )}
      <p role="status" className="mt-6">
        {isUnsaved &&
          (isSeen
            ? "Your place could not be saved. It is tried again at the next step."
            : "Your place could not be saved. Keep going tries it again.")}
      </p>
    </>
  );
}

function StepButton({ children, isOff = false, onPress }: { children: string; isOff?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={isOff}
      onClick={isOff ? undefined : onPress}
      className="border-edge hover:border-focus aria-disabled:border-line aria-disabled:text-muted min-h-12 min-w-28 cursor-pointer rounded-lg border px-5 transition-colors aria-disabled:cursor-default"
    >
      {children}
    </button>
  );
}

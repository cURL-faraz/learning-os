"use client";

import { useEffect, useState } from "react";
import { savePlace } from "./actions";

/** Replaced by ticket 6. Moves through the titles of a lesson's steps and saves the place. */
export function StepPlace({ lessonId, titles, initial }: { lessonId: string; titles: string[]; initial: number }) {
  const [step, setStep] = useState(initial);
  const [isUnsaved, setUnsaved] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    savePlace({ lessonId, step }).then(
      () => {
        if (isCurrent) setUnsaved(false);
      },
      () => {
        if (isCurrent) setUnsaved(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [lessonId, step]);

  return (
    <>
      <div aria-live="polite" className="mt-6">
        <p className="text-muted">
          Step {step + 1} of {titles.length}
        </p>
        <p className="mt-1 text-xl font-semibold">{titles[step]}</p>
      </div>
      <div className="mt-8 flex gap-3">
        <StepButton isOff={step === 0} onPress={() => { setStep(step - 1); }}>Previous</StepButton>
        <StepButton isOff={step >= titles.length - 1} onPress={() => { setStep(step + 1); }}>Next</StepButton>
      </div>
      <p role="status" className="mt-6">
        {isUnsaved && "Your place could not be saved. It is tried again at the next step."}
      </p>
    </>
  );
}

function StepButton({ children, isOff, onPress }: { children: string; isOff: boolean; onPress: () => void }) {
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

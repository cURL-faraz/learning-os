"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { savePlace } from "./actions";

interface StepPlaceProps {
  lessonId: string;
  titles: string[];
  initial: number;
  /** The step after which a part session is over, or null when the session is the rest of the lesson. */
  sessionEnd: number | null;
}

/** Replaced by ticket 6. Moves through the titles of a lesson's steps and saves the place. */
export function StepPlace({ lessonId, initial, ...now }: StepPlaceProps) {
  // The lesson as it was opened. A later copy may have other steps, and `step` counts in this one.
  const [{ titles, sessionEnd }] = useState(now);
  const [step, setStep] = useState(initial);
  const [isUnsaved, setUnsaved] = useState(false);
  const title = titles[step] ?? "";

  const router = useRouter();
  const isOpening = useRef(true);
  const saving = useRef(Promise.resolve());

  useEffect(() => {
    let isCurrent = true;
    saving.current = savePlace({ lessonId, step: { index: step, title }, isOpening: isOpening.current }).then(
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
  }, [lessonId, step, title]);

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
      <div aria-live="polite" className="mt-6">
        <p className="text-muted">
          Step {step + 1} of {titles.length}
        </p>
        <p className="mt-1 text-xl font-semibold">{title}</p>
      </div>
      <div className="mt-8 flex gap-3">
        <StepButton isOff={step === 0} onPress={() => { setStep(step - 1); }}>Previous</StepButton>
        <StepButton isOff={step >= titles.length - 1} onPress={() => { setStep(step + 1); }}>Next</StepButton>
      </div>
      {step === sessionEnd && (
        <p className="mt-6">
          This session ends here.{" "}
          <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Go to Today
          </Link>
        </p>
      )}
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

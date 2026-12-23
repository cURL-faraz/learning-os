"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { savePlace } from "./actions";
import type { Standing } from "./lesson-view";

interface Start {
  lessonId: string;
  titles: string[];
  step: number;
  /** The last step of a part session, or null when the session is the rest of the lesson. */
  sessionEnd: number | null;
  standing: Standing;
}

/** Where the learner is in an open lesson. Saves every move, and keeps what the server says is left. */
export function usePlace({ lessonId, titles, step: initial, sessionEnd, standing: known }: Start) {
  // After the last step of a part session, the place is the next step, which is not shown yet.
  // `moves` counts, so that going to the step already shown is a move too.
  const [{ step, isSeen, moves }, setPlace] = useState({ step: initial, isSeen: true, moves: 0 });
  const [isPart, setPart] = useState(sessionEnd !== null);
  /** What the last failed save was about. */
  const [unsaved, setUnsaved] = useState<"place" | "exercise" | null>(null);
  const [standing, setStanding] = useState(known);
  const title = titles[step] ?? "";
  const isLast = step >= titles.length - 1;

  const goTo = (next: number) => { setPlace({ step: next, isSeen: true, moves: moves + 1 }); };
  const goOn = () => {
    if (!isLast) setPlace({ step: step + 1, isSeen: !(isPart && step === sessionEnd), moves: moves + 1 });
  };
  const goBack = () => {
    if (step > 0) goTo(step - 1);
  };
  const keepGoing = () => {
    setPart(false);
    goTo(step);
  };

  const router = useRouter();
  const isOpening = useRef(true);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  /** Takes over what the server says after an event, and makes leaving wait for it. */
  const follow = useCallback((event: Promise<Standing>): Promise<void> => {
    const followed = event.then(setStanding);
    saving.current = Promise.allSettled([saving.current, followed]);
    return followed;
  }, []);

  useEffect(() => {
    let isCurrent = true;
    follow(savePlace({ lessonId, step: { index: step, title, isSeen }, isOpening: isOpening.current })).then(
      () => {
        isOpening.current = false;
        if (isCurrent) setUnsaved(null);
      },
      () => {
        if (isCurrent) setUnsaved("place");
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [follow, lessonId, step, title, isSeen]);

  // On leaving: the next screen may have been read before the last step was saved, and the copy of this
  // page that the browser keeps still starts at the step it was opened with.
  useEffect(
    () => () => {
      void saving.current.then(() => { router.refresh(); });
    },
    [router],
  );

  /** An exercise's event: the end of the lesson waits for it. */
  const followExercise = (event: Promise<Standing>) => {
    follow(event).catch(() => { setUnsaved("exercise"); });
  };
  return { step, isSeen, moves, isLast, unsaved, standing, goTo, goOn, goBack, keepGoing, followExercise };
}

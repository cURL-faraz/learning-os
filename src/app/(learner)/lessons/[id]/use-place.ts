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

/** Saves one thing. Gives null when the lesson was edited and no longer has it. */
type Save = () => Promise<Standing | null>;

/** Where the learner is in an open lesson. Saves every move, and keeps what the server says is left. */
export function usePlace({ lessonId, titles, step: initial, sessionEnd, standing: known }: Start) {
  // After the last step of a part session, the place is the next step, which is not shown yet.
  // `moves` counts, so that going to the step already shown is a move too.
  const [{ step, isSeen, moves }, setPlace] = useState({ step: initial, isSeen: true, moves: 0 });
  const [isPart, setPart] = useState(sessionEnd !== null);
  const [standing, setStanding] = useState(known);
  const [hasChanged, setChanged] = useState(false);
  /** How the last save of a place went. */
  const [lastSave, setLastSave] = useState<{ step: number; isSeen: boolean; isSaved: boolean } | null>(null);
  /** What the learner did in exercises that is not saved yet, oldest first. */
  const [unsavedWork, setUnsavedWork] = useState<Save[]>([]);
  const [isTrying, setTrying] = useState(false);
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

  /** Takes over what the server says, and makes leaving wait for it. Gives false when it was not saved. */
  const send = useCallback((save: Save): Promise<boolean> => {
    const sent = save().then(
      (answer) => {
        if (answer) setStanding(answer);
        else setChanged(true);
        return true;
      },
      () => false,
    );
    saving.current = Promise.all([saving.current, sent]);
    return sent;
  }, []);

  const sendPlace = useCallback(async () => {
    const isSaved = await send(() => savePlace({ lessonId, step: { index: step, title, isSeen }, isOpening: isOpening.current }));
    if (isSaved) isOpening.current = false;
    return { step, isSeen, isSaved };
  }, [send, lessonId, step, title, isSeen]);

  useEffect(() => {
    let isCurrent = true;
    void sendPlace().then((save) => {
      if (isCurrent) setLastSave(save);
    });
    return () => {
      isCurrent = false;
    };
  }, [sendPlace]);

  // On leaving: the next screen may have been read before the last step was saved, and the copy of this
  // page that the browser keeps still starts at the step it was opened with.
  useEffect(
    () => () => {
      void saving.current.then(() => { router.refresh(); });
    },
    [router],
  );

  /** Saves an attempt or an opened solution. */
  const saveWork = (save: Save) => {
    void send(save).then((isSaved) => {
      if (!isSaved) setUnsavedWork((all) => [...all, save]);
    });
  };

  const isPlaceUnsaved = lastSave?.isSaved === false;
  const tryAgain = async () => {
    if (isTrying) return;
    setTrying(true);
    if (isPlaceUnsaved) setLastSave(await sendPlace());
    for (const save of unsavedWork) {
      if (await send(save)) setUnsavedWork((all) => all.filter((other) => other !== save));
    }
    setTrying(false);
  };

  return {
    step,
    isSeen,
    moves,
    isLast,
    standing,
    /** The server has taken this very place, so `standing` counts it. */
    isPlaceSaved: lastSave?.isSaved === true && lastSave.step === step && lastSave.isSeen === isSeen,
    hasChanged,
    noteChange: () => { setChanged(true); },
    unsaved: { place: isPlaceUnsaved, work: unsavedWork.length > 0 },
    isTrying,
    tryAgain,
    goTo,
    goOn,
    goBack,
    keepGoing,
    saveWork,
  };
}

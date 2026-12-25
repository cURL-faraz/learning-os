"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { showFresh } from "../../show-fresh";
import { saveAnswer, savePlace, type AnswerInput } from "./actions";
import type { Feedback, LessonView } from "./lesson-view";
import type { Standing } from "./standing";
import { noteLeft } from "./use-latest-copy";

interface Start {
  lessonId: string;
  /** The latest copy of the lesson that came, which is the one the browser keeps. */
  copy: LessonView;
  titles: string[];
  step: number;
  /** The furthest step that was seen before, on any device. */
  furthest: number;
  /** The last step of a part session, or null when the session is the rest of the lesson. */
  sessionEnd: number | null;
  /**
   * The saved place, when the learner came from Review to one step, or null. They are on a visit until
   * they move to that place or past it. Till then the place stays as it is saved.
   */
  visitUntil: number | null;
  standing: Standing;
  /** Settles once the saves have ended that were on their way when this copy was left before. */
  earlierSaves?: (() => Promise<unknown>) | undefined;
}

/** Saves one thing. Gives null when the lesson was edited and no longer has it. */
type Save = () => Promise<Standing | null>;

/** Where the learner is in an open lesson. Saves every move, and keeps what the server says is left. */
export function usePlace({ lessonId, copy, titles, step: initial, furthest: known, sessionEnd, visitUntil, standing: knownStanding, earlierSaves }: Start) {
  // After the last step of a part session, the place is the next step, which is not shown yet.
  // `moves` counts, so that going to the step already shown is a move too.
  const [{ step, isSeen, moves, isVisit }, setPlace] = useState({ step: initial, isSeen: true, moves: 0, isVisit: visitUntil !== null });
  /** The last step shown so far, as far as this page knows. Going back does not lower it. */
  const [furthest, setFurthest] = useState(Math.max(initial, known));
  const [isPart, setPart] = useState(sessionEnd !== null);
  const [standing, setStanding] = useState(knownStanding);
  const [hasChanged, setChanged] = useState(false);
  /** How the last save of a place went. */
  const [lastSave, setLastSave] = useState<{ step: number; isSeen: boolean; isSaved: boolean } | null>(null);
  /** What the learner did in exercises that is not saved yet, oldest first. */
  const unsavedWork = useRef<readonly Save[]>([]);
  const [isWorkUnsaved, setWorkUnsaved] = useState(false);
  const [isTrying, setTrying] = useState(false);
  const title = titles[step] ?? "";
  const isLast = step >= titles.length - 1;

  const move = (next: number, isSeen: boolean) => {
    setPlace({ step: next, isSeen, moves: moves + 1, isVisit: isVisit && next < (visitUntil ?? 0) });
    if (isSeen) setFurthest(Math.max(furthest, next));
  };
  const goTo = (next: number) => { move(next, true); };
  const goOn = () => {
    if (!isLast) move(step + 1, !(isPart && step === sessionEnd));
  };
  const goBack = () => {
    if (step > 0) goTo(step - 1);
  };
  const keepGoing = () => {
    setPart(false);
    goTo(step);
  };

  const isOpening = useRef(true);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  /** Takes over what the server says, and makes leaving wait for it. Gives false when it was not saved. */
  const send = useCallback((save: Save, isWork = false): Promise<boolean> => {
    const sent = save()
      .then(
        (answer) => {
          if (answer) setStanding(answer);
          else setChanged(true);
          return true;
        },
        () => false,
      )
      .then((isSaved) => {
        if (isWork) {
          const others = unsavedWork.current.filter((other) => other !== save);
          unsavedWork.current = isSaved ? others : [...others, save];
          setWorkUnsaved(unsavedWork.current.length > 0);
        }
        return isSaved;
      });
    saving.current = Promise.all([saving.current, sent]);
    return sent;
  }, []);

  const sendPlace = useCallback(async () => {
    const isSaved = await send(() => savePlace({ lessonId, step: { index: step, title, isSeen }, isOpening: isOpening.current, isVisit }));
    if (isSaved) isOpening.current = false;
    return { step, isSeen, isSaved };
  }, [send, lessonId, step, title, isSeen, isVisit]);

  useEffect(() => {
    let isCurrent = true;
    void sendPlace().then((save) => {
      if (isCurrent) setLastSave(save);
    });
    return () => {
      isCurrent = false;
    };
  }, [sendPlace]);

  // An earlier save can arrive after a newer one, and take the place back to its older step.
  const placeNow = useRef({ send: sendPlace, hasMoved: false });
  useEffect(() => { placeNow.current = { send: sendPlace, hasMoved: moves > 0 }; }, [sendPlace, moves]);
  const correcting = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!earlierSaves) return;
    correcting.current = earlierSaves().then(async () => {
      if (placeNow.current.hasMoved) setLastSave(await placeNow.current.send());
    });
  }, [earlierSaves]);

  // The step in the address was only the first one: a reload goes to the saved place.
  useEffect(() => {
    const address = new URL(window.location.href);
    if (!moves || !address.searchParams.has("step")) return;
    address.searchParams.delete("step");
    window.history.replaceState(null, "", address);
  }, [moves]);

  // On leaving: the next screen may have been read before the last step was saved, and the copy of this
  // page that the browser keeps still starts at the step it was opened with. Work that could not be saved
  // gets one more try, because nothing on the next screen asks for it.
  const last = useRef({ copy, step });
  useEffect(() => { last.current = { copy, step }; }, [copy, step]);
  useEffect(
    () => () => {
      const retried = saving.current.then(() => Promise.all(unsavedWork.current.map((save) => send(save, true))));
      saving.current = Promise.all([retried, correcting.current]);
      void saving.current.then(showFresh);
      // Going back may come before all that.
      noteLeft(last.current.copy, { step: last.current.step, saved: () => saving.current });
    },
    [send],
  );

  /** Saves an attempt, a skip or an opened solution. */
  const saveWork = (save: Save) => { void send(save, true); };
  /** Makes leaving the lesson wait for something that is on its way. */
  const waitFor = (sent: Promise<unknown>) => { saving.current = Promise.allSettled([saving.current, sent]); };
  /** Saves an answer, which can be the last thing that was left. The question itself says when that fails. */
  const answerQuestion = async (answer: AnswerInput): Promise<Feedback | null> => {
    const sent = saveAnswer({ ...answer, isVisit });
    saving.current = Promise.allSettled([saving.current, sent]);
    const saved = await sent;
    if (saved) setStanding(saved.standing);
    return saved?.feedback ?? null;
  };

  const isPlaceSaved = lastSave?.isSaved === true && lastSave.step === step && lastSave.isSeen === isSeen;
  /** Gives true when nothing is left unsaved. */
  const tryAgain = async (): Promise<boolean> => {
    if (isTrying) return false;
    setTrying(true);
    // What is still on its way may fail, too.
    await saving.current;
    const place = isPlaceSaved ? lastSave : await sendPlace();
    setLastSave(place);
    for (const save of unsavedWork.current) await send(save, true);
    setTrying(false);
    return place.isSaved && unsavedWork.current.length === 0;
  };
  /** Each saves what one part of the page keeps itself, and gives false when that fails. */
  const saveRest = useRef(new Set<() => Promise<boolean>>());
  /** Gives the way to stop it. */
  const beforeOpenAgain = useCallback((save: () => Promise<boolean>) => {
    const all = saveRest.current;
    all.add(save);
    return () => { all.delete(save); };
  }, []);
  /** Reads the lesson anew, but only when nothing gets lost by it. */
  const openAgain = async () => {
    if (!(await tryAgain())) return;
    const saved = await Promise.all([...saveRest.current].map((save) => save()));
    if (saved.every(Boolean)) window.location.reload();
  };

  return {
    step,
    isSeen,
    furthest: standing.isDone || standing.isEndSeen ? titles.length - 1 : furthest,
    moves,
    isVisit,
    isLast,
    standing,
    /** The server has taken this very place, so `standing` counts it. */
    isPlaceSaved,
    hasChanged,
    noteChange: () => { setChanged(true); },
    unsaved: { place: lastSave?.isSaved === false, work: isWorkUnsaved },
    isTrying,
    tryAgain,
    openAgain,
    beforeOpenAgain,
    goTo,
    goOn,
    goBack,
    keepGoing,
    saveWork,
    waitFor,
    answerQuestion,
  };
}

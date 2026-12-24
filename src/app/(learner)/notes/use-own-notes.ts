"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { OwnNotes } from "@/notes";
import { listen } from "../parked/drafts";
import { readOwnNotes } from "./actions";
import type { KeptNotes } from "./keeper";
import { keeperOf, listenToUnsaved, unsavedLesson } from "./keepers";

export interface OwnNotesState extends KeptNotes {
  write: (text: string) => void;
  /** Gives true when nothing is left unsaved. */
  save: () => Promise<boolean>;
  settle: (choice: "both" | "mine" | "other") => void;
}

/** The learner's own notes on one lesson, saved by themselves. Every field on this page shares them. `saved` may come from an older copy of the page. */
export function useOwnNotes(lessonId: string, saved: OwnNotes): OwnNotesState {
  const [keeper] = useState(() => keeperOf(lessonId, saved));
  const notes = useSyncExternalStore(keeper.listen, keeper.read, keeper.read);
  const router = useRouter();

  useEffect(() => { keeper.takeOver(saved); }, [keeper, saved]);
  // Hears of a log out in another tab, and of drafts that other tabs change.
  useEffect(() => listen(() => undefined), []);
  useEffect(() => { keeper.restore(); }, [keeper]);
  useEffect(() => {
    // Another tab may have saved some meanwhile. On a phone, leaving may be the last thing this page hears of.
    const onShown = () => {
      if (!keeper.isClean()) void keeper.save();
      else if (document.visibilityState === "visible") void readOwnNotes({ lessonId }).then(keeper.takeOver, () => undefined);
    };
    document.addEventListener("visibilitychange", onShown);
    return () => { document.removeEventListener("visibilitychange", onShown); };
  }, [keeper, lessonId]);
  // The next screen may have been read before the last words were saved.
  useEffect(
    () => () => {
      if (!keeper.isClean() || keeper.read().hasSaved) void keeper.save().then(() => { router.refresh(); });
    },
    [keeper, router],
  );

  return { ...notes, write: keeper.write, save: keeper.save, settle: keeper.settle };
}

/** The lesson whose own notes wait in this browser because they could not be saved, or null. */
export const useUnsavedNotes = () => useSyncExternalStore(listenToUnsaved, unsavedLesson, () => null);

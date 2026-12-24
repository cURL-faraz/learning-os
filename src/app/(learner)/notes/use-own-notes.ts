"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { z } from "zod/mini";
import type { OwnNotes } from "@/notes";
import { readOwnNotes, saveOwnNotes } from "./actions";
import { createKeeper, type KeptNotes } from "./keeper";

const draftSchema = z.object({ text: z.string(), version: z.int() });

/** What is not saved yet, for this tab alone, so that two tabs do not mix. Storage may be full or blocked; then it lives as long as the page. */
const draftOf = (lessonId: string) => {
  const key = `own-notes:${lessonId}`;
  return {
    read: () => {
      try {
        return draftSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null")).data ?? null;
      } catch {
        return null;
      }
    },
    write: (notes: OwnNotes | null) => {
      try {
        if (notes) sessionStorage.setItem(key, JSON.stringify(notes));
        else sessionStorage.removeItem(key);
      } catch {
        // The field still has it.
      }
    },
  };
};

export interface OwnNotesState extends KeptNotes {
  write: (text: string) => void;
  /** Gives true when nothing is left unsaved. */
  save: () => Promise<boolean>;
  settle: (choice: "both" | "mine" | "other") => void;
}

/** The learner's own notes on one lesson, saved by themselves. Every field of one screen shares one of these. */
export function useOwnNotes(lessonId: string, initial: OwnNotes): OwnNotesState {
  const [keeper] = useState(() => createKeeper({ saved: initial, send: (notes) => saveOwnNotes({ lessonId, ...notes }), draft: draftOf(lessonId) }));
  const notes = useSyncExternalStore(keeper.listen, keeper.read, keeper.read);
  const router = useRouter();

  useEffect(() => { keeper.takeOver(initial); }, [keeper, initial]);
  useEffect(() => { keeper.restore(); }, [keeper]);
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (!keeper.isClean()) event.preventDefault(); };
    const retry = () => { if (!keeper.isClean()) void keeper.save(); };
    // Another tab may have saved some meanwhile. On a phone, leaving may be the last thing this page hears of.
    const onShown = () => {
      if (!keeper.isClean()) void keeper.save();
      else if (document.visibilityState === "visible") void readOwnNotes({ lessonId }).then(keeper.takeOver, () => undefined);
    };
    window.addEventListener("beforeunload", ask);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", onShown);
    return () => {
      window.removeEventListener("beforeunload", ask);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", onShown);
    };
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

// One keeper for each lesson's own notes, for as long as this page lives. The lesson and the cheat sheet
// share it, so words go along from one to the other, also while they are being saved. What is not saved
// is kept by the rule of `parked/drafts.ts`.

import type { OwnNotes } from "@/notes";
import { dropDraft, keepDraft, listen, notesDrafts, notesLessonOf, placeOf, readNotesDrafts, type Known } from "../parked/drafts";
import { saveOwnNotes } from "./actions";
import { createKeeper, type Keeper } from "./keeper";

const keepers = new Map<string, Keeper>();

function draftOf(lessonId: string) {
  let known: Known = null;
  return {
    write: (notes: OwnNotes | null) => {
      if (notes) known = keepDraft(known, { place: placeOf.notes(lessonId), words: notes.text, seen: String(notes.version) });
      else {
        dropDraft(known);
        known = null;
      }
    },
    find: () =>
      readNotesDrafts(lessonId).flatMap((draft) => {
        const { id, words, seen } = draft;
        if (id === known?.id) return [];
        return [{ text: words, version: Number(seen) || 0, take: () => { known = { id, words }; }, drop: () => { dropDraft({ id, words }); } }];
      }),
  };
}

const retry = () => { for (const keeper of keepers.values()) if (!keeper.isClean()) void keeper.save(); };

/** Tries once to save the notes of every lesson on this page. */
export const saveAllNotes = () => Promise.all([...keepers.values()].map((keeper) => keeper.save()));

export function keeperOf(lessonId: string, saved: OwnNotes): Keeper {
  const known = keepers.get(lessonId);
  if (known) return known;
  const keeper = createKeeper({ saved, send: (notes) => saveOwnNotes({ lessonId, ...notes }), draft: draftOf(lessonId) });
  // On the server a page belongs to one request.
  if (typeof window === "undefined") return keeper;
  if (!keepers.size) window.addEventListener("online", retry);
  keepers.set(lessonId, keeper);
  return keeper;
}

/** After a log out: this page holds no notes any more. */
export function forgetKeepers() {
  keepers.clear();
  window.removeEventListener("online", retry);
}

/** The lesson with the latest notes that are not saved, and are not being saved right now. */
export const unsavedLesson = (): string | null =>
  notesDrafts().map(notesLessonOf).find((lessonId) => lessonId !== undefined && keepers.get(lessonId)?.read().state !== "saving") ?? null;
export function listenToUnsaved(listener: () => void) {
  const stops = [listen(listener), ...[...keepers.values()].map((keeper) => keeper.listen(listener))];
  return () => { for (const stop of stops) stop(); };
}

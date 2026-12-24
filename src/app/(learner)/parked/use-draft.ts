"use client";

import { useCallback, useEffect, useRef } from "react";

/** Saves what is in an open field as it is now. Gives false when that fails. */
export type SaveDraft = () => Promise<boolean>;

/** Keeps what is typed in and not saved, by field, so that no way of leaving the screen loses it. */
export function useDraft(onSavedLate: () => void) {
  const drafts = useRef(new Map<string, SaveDraft>());
  const late = useRef(onSavedLate);
  useEffect(() => { late.current = onSavedLate; });

  // The browser asks first when the whole page goes.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => { if (drafts.current.size) event.preventDefault(); };
    window.addEventListener("beforeunload", ask);
    return () => { window.removeEventListener("beforeunload", ask); };
  }, []);
  const saveDraft = useCallback(async () => (await Promise.all([...drafts.current.values()].map((save) => save()))).every(Boolean), []);
  // Another screen of the app cannot ask, so it is saved.
  useEffect(() => {
    const all = drafts.current;
    return () => { if (all.size) void saveDraft().then(() => { late.current(); }); };
  }, [saveDraft]);

  const setDraft = useCallback((field: string, save: SaveDraft | null) => {
    if (save) drafts.current.set(field, save);
    else drafts.current.delete(field);
  }, []);
  const hasDraft = useCallback(() => drafts.current.size > 0, []);
  const clear = useCallback(() => { drafts.current.clear(); }, []);
  return { setDraft, hasDraft, saveDraft, clear };
}
export type Draft = ReturnType<typeof useDraft>;

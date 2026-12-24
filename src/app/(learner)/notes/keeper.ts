import type { OwnNotes } from "@/notes";
import { longestNotes } from "./limits";

export interface KeptNotes {
  text: string;
  state: "saved" | "saving" | "failed" | "too-long" | "conflict";
  /** What another tab or device saved meanwhile, until the learner decides. */
  other: string | null;
  /** Something was saved since the page was opened. */
  hasSaved: boolean;
}

interface Options {
  saved: OwnNotes;
  send: (notes: OwnNotes) => Promise<{ isSaved: boolean; latest: OwnNotes }>;
  /** Where unsaved notes wait, so that a reload does not lose them. Null clears it. */
  draft: { read: () => OwnNotes | null; write: (notes: OwnNotes | null) => void };
  /** How long the learner stops writing before it saves, in milliseconds. */
  pause?: number;
}

/**
 * Keeps the learner's own notes on one lesson and saves them by itself. What is written is never lost:
 * a save that fails leaves it here and in the draft, and notes from another tab are never overwritten.
 */
export function createKeeper({ saved, send, draft, pause = 800 }: Options) {
  let notes: KeptNotes = { text: saved.text, state: "saved", other: null, hasSaved: false };
  /** The text is null when it is not known: then these words started from an older one. */
  let latest: { text: string | null; version: number } = saved;
  /** In a conflict, what the server has. Until it is settled `latest` stays, so that a reload meets the conflict again. */
  let theirs: OwnNotes | null = null;
  let sending: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Sent without an answer. The server may have them after all, and then they are no one else's. */
  const lost = new Set<string>();
  const listeners = new Set<() => void>();

  const set = (change: Partial<KeptNotes>) => {
    notes = { ...notes, ...change };
    for (const listener of listeners) listener();
  };
  const isClean = () => notes.text === latest.text;
  const keepDraft = () => { draft.write(isClean() ? null : { text: notes.text, version: latest.version }); };

  async function sendAll(): Promise<boolean> {
    while (!isClean()) {
      const { text } = notes;
      if (text.length > longestNotes) {
        set({ state: "too-long" });
        return false;
      }
      set({ state: "saving" });
      let answer: Awaited<ReturnType<typeof send>>;
      try {
        answer = await send({ text, version: latest.version });
      } catch {
        lost.add(text);
        set({ state: "failed" });
        return false;
      }
      const isOurs = answer.isSaved || lost.has(answer.latest.text) || answer.latest.text === latest.text;
      if (!isOurs) {
        theirs = answer.latest;
        set({ state: "conflict", other: answer.latest.text });
        return false;
      }
      latest = { text: answer.isSaved ? text : answer.latest.text, version: answer.latest.version };
      if (answer.isSaved) {
        lost.clear();
        set({ hasSaved: true });
      }
      keepDraft();
    }
    set({ state: "saved" });
    return true;
  }

  /** Gives true when nothing is left unsaved. */
  const save = (): Promise<boolean> => {
    clearTimeout(timer);
    if (notes.other !== null) return Promise.resolve(false);
    sending ??= sendAll().finally(() => { sending = null; });
    return sending;
  };

  function write(text: string) {
    clearTimeout(timer);
    set({ text });
    keepDraft();
    if (notes.other !== null) return;
    // It says so at once, and not only after the pause.
    if (text.length > longestNotes) set({ state: "too-long" });
    else {
      if (!sending) set({ state: isClean() ? "saved" : "saving" });
      timer = setTimeout(() => void save(), pause);
    }
  }

  return {
    read: () => notes,
    listen: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    write,
    save,
    isClean,
    /** Takes over what was saved elsewhere, when nothing is unsaved here. */
    takeOver: (newer: OwnNotes) => {
      if (!isClean() || sending || newer.version <= latest.version) return;
      latest = newer;
      set({ text: newer.text });
    },
    /** Brings back what was not saved before a reload. */
    restore: () => {
      const kept = draft.read();
      if (!kept || !isClean() || kept.text === latest.text) return;
      if (kept.version !== latest.version) latest = { text: null, version: kept.version };
      write(kept.text);
      void save();
    },
    /** Ends a conflict in the way the learner chose. */
    settle: (choice: "both" | "mine" | "other") => {
      if (!theirs) return;
      const { text } = notes;
      const other = theirs.text;
      latest = theirs;
      theirs = null;
      set({ other: null, text: choice === "mine" ? text : choice === "other" ? other : [text.trimEnd(), other].filter(Boolean).join("\n\n") });
      keepDraft();
      void save();
    },
  };
}
export type Keeper = ReturnType<typeof createKeeper>;

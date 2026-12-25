import type { OwnNotes } from "@/notes";
import { longestNotes } from "./limits";

export interface KeptNotes {
  text: string;
  state: "saved" | "saving" | "failed" | "too-long" | "conflict";
  /** Other words for the same notes, until the learner decides. */
  other: string | null;
  /** Another tab or device saved them meanwhile, or the learner wrote them earlier and they were never saved. */
  origin: "elsewhere" | "earlier";
  /** Something was saved since the page was opened. */
  hasSaved: boolean;
}

/** Notes that were not saved. */
export interface Unsaved extends OwnNotes {
  /** From here on they are the draft of this keeper. */
  take: () => void;
  drop: () => void;
}
interface Options {
  saved: OwnNotes;
  send: (notes: OwnNotes) => Promise<{ isSaved: boolean; latest: OwnNotes }>;
  /** Where unsaved notes wait, so that nothing loses them. Null clears this keeper's own, and `find` gives all others, the latest first. */
  draft: { write: (notes: OwnNotes | null) => void; find: () => Unsaved[] };
  /** How long the learner stops writing before it saves, in milliseconds. */
  pause?: number;
}

/**
 * Keeps the learner's own notes on one lesson and saves them by itself. What is written is never lost:
 * a save that fails leaves it here and in the draft, and notes from another tab are never overwritten.
 */
export function createKeeper({ saved, send, draft, pause = 800 }: Options) {
  let notes: KeptNotes = { text: saved.text, state: "saved", other: null, origin: "elsewhere", hasSaved: false };
  /** The text is null when it is not known: then these words started from an older one. */
  let latest: { text: string | null; version: number } = saved;
  /** In a conflict, what the server has. Until it is settled `latest` stays, so that a reload meets the conflict again. */
  let theirs: OwnNotes | null = null;
  /** Unsaved words from before. They stay where they are kept until the learner decides. */
  let earlier: Unsaved[] = [];
  let sending: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Sent without an answer, or perhaps sent by another page. The server may have them after all, and then they are no one else's. */
  const lost = new Set<string>();
  const listeners = new Set<() => void>();

  const set = (change: Partial<KeptNotes>) => {
    notes = { ...notes, ...change };
    for (const listener of listeners) listener();
  };
  const isClean = () => notes.text === latest.text;
  const offer = () => { set({ other: theirs?.text ?? earlier[0]?.text ?? null, origin: theirs ? "elsewhere" : "earlier" }); };
  /** No draft is offered with words that are saved, or that the learner has decided about. Any other stays. */
  const dropEarlier = (isKnown: (words: string) => boolean) => {
    earlier = earlier.filter((one) => {
      if (!isKnown(one.text)) return true;
      one.drop();
      return false;
    });
  };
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
        set({ state: "conflict" });
        offer();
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
    if (theirs) return Promise.resolve(false);
    sending ??= sendAll().finally(() => { sending = null; });
    return sending;
  };

  function write(text: string) {
    clearTimeout(timer);
    set({ text });
    keepDraft();
    if (theirs) return;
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
    /** Takes over what was saved elsewhere, when nothing is unsaved here. The server may have cleaned the same version. */
    takeOver: (newer: OwnNotes) => {
      if (!isClean() || sending || newer.version < latest.version || newer.text === latest.text && newer.version === latest.version) return;
      latest = newer;
      set({ text: newer.text });
    },
    /** Brings back what was not saved before. The latest goes on where it ended, and any others are offered. */
    restore: () => {
      const found = draft.find();
      const onPage = latest.text;
      if (isClean()) {
        while (found[0]?.text === latest.text) found.shift()?.drop();
        const kept = found.shift();
        if (kept) {
          kept.take();
          // The page that wrote it may have sent it after all.
          lost.add(kept.text);
          if (kept.version !== latest.version) latest = { text: null, version: kept.version };
          write(kept.text);
          void save();
        }
      }
      earlier = found;
      dropEarlier((words) => !words.trim() || [notes.text, latest.text, onPage].includes(words));
      offer();
    },
    /** Ends the choice between two texts in the way the learner chose. */
    settle: (choice: "both" | "mine" | "other") => {
      const other = theirs?.text ?? earlier[0]?.text;
      if (other === undefined) return;
      const { text } = notes;
      if (theirs) latest = theirs;
      theirs = null;
      write(choice === "mine" ? text : choice === "other" ? other : [text.trimEnd(), other].filter(Boolean).join("\n\n"));
      // Only now, so that the words are never in no place at all.
      dropEarlier((words) => words === other);
      offer();
      void save();
    },
  };
}
export type Keeper = ReturnType<typeof createKeeper>;

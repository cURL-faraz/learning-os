// What the learner typed in about a question and has not saved. It is kept in this browser until it is
// saved or thrown away, whatever happens to the field. Where the storage is full, blocked or missing, it
// lives as long as the page, and the browser asks before that goes.

import { useSyncExternalStore } from "react";
import { z } from "zod/mini";

const quoteSchema = z.object({ stepTitle: z.string(), quote: z.string(), before: z.string(), after: z.string() });
const draftSchema = z.object({
  id: z.string(),
  /** What it belongs to: a place in a lesson, or a question. */
  place: z.string(),
  words: z.string(),
  /** What was saved when the learner began to write. */
  seen: z.nullable(z.string()),
  at: z.number(),
  /** Only for a question that is not parked yet. */
  about: z.optional(z.object({ lessonId: z.string(), lessonTitle: z.string(), quote: quoteSchema })),
});
export type Draft = z.infer<typeof draftSchema>;
export type About = NonNullable<Draft["about"]>;

export const placeOf = {
  park: ({ lessonId, quote: { stepTitle, quote, before, after } }: About) => JSON.stringify(["park", lessonId, stepTitle, before, quote, after]),
  reword: (questionId: string) => `reword ${questionId}`,
  answer: (questionId: string) => `answer ${questionId}`,
};
/** The question that a new wording or an answer is for. */
export const questionOf = ({ place }: Draft) => /^(?:reword|answer) (.+)$/.exec(place)?.[1];

const prefix = "parked-draft:";
const none: readonly Draft[] = [];
const listeners = new Set<() => void>();
/** This page's copy. Null until something asks for it. */
let drafts: Map<string, Draft> | null = null;
let list: readonly Draft[] = none;
/** Those written on this page. */
const own = new Set<string>();
/** Those that the storage did not take. */
const unstored = new Set<string>();

function parse(value: string | null): Draft | undefined {
  try {
    return draftSchema.safeParse(JSON.parse(value ?? "null")).data;
  } catch {
    return undefined;
  }
}

function all(): Map<string, Draft> {
  if (drafts) return drafts;
  drafts = new Map();
  try {
    for (const key of Object.keys(localStorage)) {
      const draft = key.startsWith(prefix) ? parse(localStorage.getItem(key)) : undefined;
      if (draft) drafts.set(draft.id, draft);
    }
  } catch {
    // Then there is only what this page keeps itself.
  }
  sort();
  return drafts;
}
const sort = () => { list = [...(drafts ?? new Map<string, Draft>()).values()].sort((a, b) => b.at - a.at); };
function tell() {
  sort();
  for (const listener of listeners) listener();
}

/**
 * Another tab wrote or removed one. One that began there after this page read them is left to that tab, or
 * a field would open here while the learner types there.
 */
function onStorage({ key, newValue }: StorageEvent) {
  if (key !== null && !key.startsWith(prefix)) return;
  if (key === null) readAgain();
  else {
    const id = key.slice(prefix.length);
    const draft = parse(newValue);
    if (!all().has(id)) return;
    if (draft) all().set(id, draft);
    else all().delete(id);
  }
  tell();
}
const askFirst = (event: BeforeUnloadEvent) => { event.preventDefault(); };
function noteStored(id: string, isStored: boolean) {
  if (isStored) unstored.delete(id);
  else unstored.add(id);
  if (unstored.size) window.addEventListener("beforeunload", askFirst);
  else window.removeEventListener("beforeunload", askFirst);
}

/** The one written last for this place, on this page if there is one. */
export const findDraft = (place: string, id?: string): Draft | undefined => {
  const one = id === undefined ? undefined : all().get(id);
  if (one?.place === place) return one;
  all();
  const here = list.filter((draft) => draft.place === place);
  return here.find(({ id }) => own.has(id)) ?? here[0];
};

/** What a field knows of its own draft: the words it read or wrote last. */
export type Known = Pick<Draft, "id" | "words"> | null;

/**
 * Keeps the words, and gives what the field knows now. When another tab wrote in the same draft or
 * removed it meanwhile, these become a draft of their own, so neither replaces the other.
 */
export function keepDraft(known: Known, draft: Omit<Draft, "id" | "at">): Known {
  const isOwn = known !== null && all().get(known.id)?.words === known.words;
  const id = isOwn ? known.id : crypto.randomUUID();
  const kept = { ...draft, id, at: Date.now() };
  all().set(id, kept);
  own.add(id);
  let isStored = true;
  try {
    localStorage.setItem(prefix + id, JSON.stringify(kept));
  } catch {
    isStored = false;
  }
  noteStored(id, isStored);
  tell();
  return { id, words: draft.words };
}

/** Once it is saved or thrown away. What another tab wrote in it since stays. */
export function dropDraft(known: Known) {
  if (!known || all().get(known.id)?.words !== known.words) return;
  remove(known.id);
  tell();
}
function remove(id: string) {
  all().delete(id);
  try {
    localStorage.removeItem(prefix + id);
  } catch {
    // It was never in there.
  }
  noteStored(id, true);
}

/** When the learner removes the question itself. */
export function dropDraftsOf(questionId: string) {
  for (const draft of [...all().values()]) if (questionOf(draft) === questionId) remove(draft.id);
  tell();
}

/** At log out: nothing private stays behind in the browser. */
export function clearDrafts() {
  for (const id of [...all().keys()]) remove(id);
  try {
    // Also those that could not be read.
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
  } catch {
    // Nothing is stored then.
  }
  tell();
}

/** Nobody listened for a while, and other tabs may have written since. */
function readAgain() {
  const kept = [...(drafts ?? new Map<string, Draft>()).values()].filter(({ id }) => unstored.has(id));
  drafts = null;
  for (const draft of kept) all().set(draft.id, draft);
  all();
  sort();
}

/** Hears of every change, also of those in other tabs. */
export function listen(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("storage", onStorage);
    readAgain();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}
const snapshot = () => {
  all();
  return list;
};

/** All of them, the latest first. None while the page comes from the server. */
export const useDrafts = () => useSyncExternalStore(listen, snapshot, () => none);

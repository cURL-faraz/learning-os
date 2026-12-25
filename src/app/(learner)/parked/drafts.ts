// What the learner typed in, about a question, in a quiz or mock interview or as their own notes, and has not saved. It is kept in this browser until it is
// saved or thrown away, whatever happens to the field. Where the storage is full, blocked or missing, it
// lives as long as the page, and the browser asks before that goes.

import { useSyncExternalStore } from "react";
import { z } from "zod/mini";
import { storable } from "@/text";

const quoteSchema = z.object({ stepTitle: z.string(), quote: z.string(), before: z.string(), after: z.string() });
const draftSchema = z.object({
  /** Also the id of the question that is parked from it, so trying again never parks a second one. */
  id: z.string(),
  /** What it belongs to: a place in a lesson, or a question. */
  place: z.string(),
  words: z.string(),
  /** What was saved when the learner began to write. For own notes its version. */
  seen: z.nullable(z.string()),
  at: z.number(),
  /** What was sent to be parked. The reply can get lost, so it may be saved already. */
  sent: z.optional(z.string()),
  /** What a quiz or an interview is called at log out, such as "quiz of 5 January". */
  from: z.optional(z.string()),
  /** Only for a question that is not parked yet. */
  about: z.optional(z.object({ lessonId: z.string(), lessonTitle: z.string(), quote: quoteSchema })),
});
export type Draft = z.infer<typeof draftSchema>;
export type About = NonNullable<Draft["about"]>;

export const placeOf = {
  park: ({ lessonId, quote: { stepTitle, quote, before, after } }: About) => JSON.stringify(["park", lessonId, stepTitle, before, quote, after]),
  reword: (questionId: string) => `reword ${questionId}`,
  answer: (questionId: string) => `answer ${questionId}`,
  notes: (lessonId: string) => `notes ${lessonId}`,
  quiz: (quizId: string, questionId: string) => `quiz ${quizId} ${questionId}`,
  interview: (interviewId: string, questionId: string) => `interview ${interviewId} ${questionId}`,
};
/** The question that a new wording or an answer is for. */
export const questionOf = ({ place }: Draft) => /^(?:reword|answer) (.+)$/.exec(place)?.[1];

/** The lesson that own notes are on. */
export const notesLessonOf = ({ place }: Draft) => /^notes (.+)$/.exec(place)?.[1];

/** The question of a quiz or a mock interview that a short answer is for. */
export function askedIn({ place }: Draft): { kind: "quiz" | "interview"; id: string; questionId: string } | undefined {
  const [, kind, id, questionId] = /^(quiz|interview) (\S+) (.+)$/.exec(place) ?? [];
  return kind && id && questionId ? { kind: kind === "quiz" ? "quiz" : "interview", id, questionId } : undefined;
}

const prefix = "parked-draft:";
/** Changes with every log out. It holds no words. */
const ending = "parked-drafts-ended";
const none: readonly Draft[] = [];
const listeners = new Set<() => void>();
/** This page's copy. Null until something asks for it. */
let drafts: Map<string, Draft> | null = null;
let list: readonly Draft[] = none;
/** Those about parked questions. */
let parked: readonly Draft[] = none;
/** Those typed in a quiz or an interview. */
let inQuizzes: readonly Draft[] = none;
/** Those written on this page. */
const own = new Set<string>();
/** Those that the storage did not take. */
const unstored = new Set<string>();
/** The last log out when this page first looked. */
let lastEnding: string | null | undefined;

function readEnding() {
  try {
    return localStorage.getItem(ending);
  } catch {
    return null;
  }
}
/** The learner has logged out since, here or in another tab. This page then keeps nothing in the browser. */
function isEnded() {
  const now = readEnding();
  if (lastEnding === undefined) lastEnding = now;
  return now !== lastEnding;
}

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
    for (const key of isEnded() ? [] : Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const draft = parse(localStorage.getItem(key));
      if (draft) drafts.set(draft.id, draft);
      // Nothing could ever show it or remove it.
      else localStorage.removeItem(key);
    }
  } catch {
    // Then there is only what this page keeps itself.
  }
  sort();
  return drafts;
}
function sort() {
  list = [...(drafts ?? new Map<string, Draft>()).values()].sort((a, b) => b.at - a.at);
  parked = list.filter((draft) => notesLessonOf(draft) === undefined && askedIn(draft) === undefined);
  inQuizzes = list.filter((draft) => askedIn(draft) && draft.words.trim());
}
function tell() {
  sort();
  for (const listener of listeners) listener();
}

/**
 * Another tab wrote or removed one. One that began there after this page read them is left to that tab, or
 * a field would open here while the learner types there.
 */
function onStorage({ key, newValue }: StorageEvent) {
  if (key === ending) end();
  if (key !== null && !key.startsWith(prefix)) return;
  if (isEnded()) return;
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

/** What a field knows of its own draft: the words it read or wrote last. They are empty once it dropped it. */
export type Known = Pick<Draft, "id" | "words" | "sent"> | null;
const isOwn = (known: Known): known is NonNullable<Known> => known !== null && (readNow(known.id)?.words ?? "") === known.words;
/** As it is stored at this moment. The browser tells of another tab's change only later. */
function readNow(id: string): Draft | undefined {
  if (!unstored.has(id) && !isEnded()) {
    try {
      const draft = parse(localStorage.getItem(prefix + id));
      if (draft) all().set(id, draft);
      else all().delete(id);
    } catch {
      // Then this page's copy is all there is.
    }
  }
  return all().get(id);
}

/**
 * Keeps the words, and gives what the field knows now. When another tab wrote in the same draft or
 * removed it meanwhile, these become a draft of their own, so neither replaces the other.
 */
export function keepDraft(known: Known, draft: Omit<Draft, "id" | "at" | "sent">): NonNullable<Known> {
  if (!isOwn(known)) return store({ ...draft, id: crypto.randomUUID(), at: Date.now() });
  const sent = known.sent ?? all().get(known.id)?.sent;
  return store({ ...draft, id: known.id, at: Date.now(), ...(sent !== undefined && { sent }) });
}
function store(draft: Draft): NonNullable<Known> {
  const { id, words, sent } = draft;
  all().set(id, draft);
  own.add(id);
  let isStored = !isEnded();
  try {
    if (isStored) localStorage.setItem(prefix + id, JSON.stringify(draft));
  } catch {
    isStored = false;
  }
  noteStored(id, isStored);
  tell();
  return { id, words, ...(sent !== undefined && { sent }) };
}

/** Right before its words are sent to be parked. */
export function noteSent(known: NonNullable<Known>, sent: string): NonNullable<Known> {
  const draft = all().get(known.id);
  return draft && isOwn(known) ? store({ ...draft, sent }) : { ...known, sent };
}

/** The question with its id is another one by now, so these words get an id of their own. */
export function renewDraft(known: NonNullable<Known>): NonNullable<Known> {
  const id = crypto.randomUUID();
  const draft = all().get(known.id);
  if (!draft || !isOwn(known)) return { id, words: known.words };
  remove(known.id);
  const { place, words, seen, about } = draft;
  return store({ place, words, seen, id, at: Date.now(), ...(about && { about }) });
}

/** Once it is saved or thrown away. What another tab wrote in it since stays. */
export function dropDraft(known: Known) {
  if (!known || readNow(known.id)?.words !== known.words) return;
  remove(known.id);
  tell();
}
/** For words that turn out to be saved already, whichever tab wrote them. */
export function dropSavedDrafts(place: string, saved: string) {
  const isSaved = (words: string | undefined) => words !== undefined && storable(words).trim() === storable(saved).trim();
  const same = [...all().values()].filter((draft) => draft.place === place && isSaved(draft.words) && isSaved(readNow(draft.id)?.words));
  for (const { id } of same) remove(id);
  if (same.length) tell();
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

/** All that a log out would delete, as it is now, also what other tabs wrote. It changes nothing here. */
export function readWaiting(): Draft[] {
  const waiting = new Map([...all()].filter(([id]) => unstored.has(id)));
  try {
    for (const key of isEnded() ? [] : Object.keys(localStorage)) {
      const draft = key.startsWith(prefix) ? parse(localStorage.getItem(key)) : undefined;
      if (draft && !waiting.has(draft.id)) waiting.set(draft.id, draft);
    }
  } catch {
    // Then there is only what this page keeps itself.
  }
  return [...waiting.values()].filter(({ words }) => words.trim());
}

/** After a log out that worked: nothing private stays behind in the browser, whatever other tabs still show. */
export function clearDrafts() {
  isEnded();
  const removeAll = () => { for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key); };
  try {
    removeAll();
    localStorage.setItem(ending, crypto.randomUUID());
    // Another tab may have written one just before it could know.
    removeAll();
  } catch {
    // Nothing is stored then.
  }
  end();
}
/** This page forgets them too. What a field still shows is only on the screen. */
function end() {
  for (const id of [...all().keys()]) remove(id);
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

/** Those about parked questions, the latest first. */
export const parkedDrafts = (): readonly Draft[] => {
  all();
  return parked;
};
/** The same. None while the page comes from the server. */
export const useDrafts = () => useSyncExternalStore(listen, parkedDrafts, () => none);

/** Those typed in a quiz or an interview, the latest first. None while the page comes from the server. */
export const useQuizDrafts = () => useSyncExternalStore(listen, quizDrafts, () => none);
const quizDrafts = (): readonly Draft[] => {
  all();
  return inQuizzes;
};

/** The own notes that are not saved, the latest first. */
export const notesDrafts = (): readonly Draft[] => snapshot().filter((draft) => notesLessonOf(draft) !== undefined);
/** The same for one lesson, with those that other tabs left since this page read them. */
export function readNotesDrafts(lessonId: string): readonly Draft[] {
  readAgain();
  return list.filter((draft) => draft.place === placeOf.notes(lessonId));
}

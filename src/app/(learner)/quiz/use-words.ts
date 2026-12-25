import { useRef, useSyncExternalStore } from "react";
import { dropDraft, findDraft, keepDraft, listen, placeOf, type Known } from "../parked/drafts";

type Kind = "quiz" | "interview";

/** The words of a short answer that are kept in this browser, or nothing while the page comes from the server. */
export const useKeptWords = (kind: Kind, id: string, questionId: string) =>
  useSyncExternalStore(listen, () => findDraft(placeOf[kind](id, questionId))?.words ?? "", () => "");

export const throwWordsAway = (kind: Kind, id: string, questionId: string) => { dropDraft(findDraft(placeOf[kind](id, questionId)) ?? null); };

/** Keeps what is typed in a quiz or an interview until it is saved as an answer. `from` is what it is called at log out. */
export function useWords(kind: Kind, id: string, from: string) {
  /** By question: the draft as this page wrote it last. */
  const known = useRef(new Map<string, Known>());
  const find = (questionId: string) => known.current.get(questionId) ?? findDraft(placeOf[kind](id, questionId)) ?? null;
  const drop = (questionId: string) => {
    const draft = find(questionId);
    dropDraft(draft);
    // It stays the same draft for the next letter.
    known.current.set(questionId, draft && { ...draft, words: "" });
  };
  const keep = (questionId: string, words: string) => {
    if (words.trim()) known.current.set(questionId, keepDraft(find(questionId), { place: placeOf[kind](id, questionId), words, seen: null, from }));
    else drop(questionId);
  };
  return { keep, drop };
}

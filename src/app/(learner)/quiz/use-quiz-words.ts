import { useRef, useSyncExternalStore } from "react";
import { dropDraft, findDraft, keepDraft, listen, placeOf, type Known } from "../parked/drafts";

/** The words of a short answer that are kept in this browser, or nothing while the page comes from the server. */
export const useKeptWords = (quizId: string, questionId: string) =>
  useSyncExternalStore(listen, () => findDraft(placeOf.quiz(quizId, questionId))?.words ?? "", () => "");

export const throwWordsAway = (quizId: string, questionId: string) => { dropDraft(findDraft(placeOf.quiz(quizId, questionId)) ?? null); };

/** Keeps what is typed in a quiz until it is saved as an answer. */
export function useQuizWords(quizId: string) {
  /** By question: the draft as this page wrote it last. */
  const known = useRef(new Map<string, Known>());
  const find = (questionId: string) => known.current.get(questionId) ?? findDraft(placeOf.quiz(quizId, questionId)) ?? null;
  const drop = (questionId: string) => {
    const draft = find(questionId);
    dropDraft(draft);
    // It stays the same draft for the next letter.
    known.current.set(questionId, draft && { ...draft, words: "" });
  };
  const keep = (questionId: string, words: string) => {
    if (words.trim()) known.current.set(questionId, keepDraft(find(questionId), { place: placeOf.quiz(quizId, questionId), words, seen: null }));
    else drop(questionId);
  };
  return { keep, drop };
}

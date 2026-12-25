import { askedIn, dropSavedDrafts, placeOf, readWaiting } from "../parked/drafts";
import { readSavedWords } from "./actions";

/** Longer than this nobody waits to see their words, or to log out. */
const PATIENCE = 3000;

/**
 * A reply can get lost after the answer was saved. Asks what is saved, and forgets the words that are no longer only in this
 * browser. When that does not get through, or not soon, they all stay.
 */
export async function forgetSavedWords(): Promise<void> {
  const places = readWaiting().flatMap((draft) => askedIn(draft) ?? []);
  if (!places.length) return;
  try {
    const saved = await Promise.race([readSavedWords(places), new Promise<never>((_, reject) => { setTimeout(() => { reject(new Error("It takes too long.")); }, PATIENCE); })]);
    for (const [index, { kind, id, questionId }] of places.entries()) {
      const words = saved[index];
      if (typeof words === "string") dropSavedDrafts(placeOf[kind](id, questionId), words);
    }
  } catch {
    // Then nobody knows, and a word too many is better than one too few.
  }
}

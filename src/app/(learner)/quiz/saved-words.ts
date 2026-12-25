import { askedIn, dropSavedDrafts, placeOf, readWaiting } from "../parked/drafts";
import { readSavedWords } from "./actions";

/**
 * A reply can get lost after the answer was saved. Asks what is saved, and forgets the words that are no longer only in this
 * browser. When that does not get through, they all stay.
 */
export async function forgetSavedWords(): Promise<void> {
  const places = readWaiting().flatMap((draft) => askedIn(draft) ?? []);
  if (!places.length) return;
  try {
    const saved = await readSavedWords(places);
    for (const [index, { kind, id, questionId }] of places.entries()) {
      const words = saved[index];
      if (typeof words === "string") dropSavedDrafts(placeOf[kind](id, questionId), words);
    }
  } catch {
    // Then nobody knows, and a word too many is better than one too few.
  }
}

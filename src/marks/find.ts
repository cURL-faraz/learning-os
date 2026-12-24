import type { Quote } from "@/text";

/** Where a quote stands in a lesson: the step, counted from 0, and the characters of its text. */
export interface Place {
  step: number;
  from: number;
  to: number;
}

/**
 * A quote this long stands for itself in its own step. A shorter one, such as a single word, and any quote
 * in another step, has to be among known text: the same sentence may stand there about something else.
 */
const longEnough = 32;
/** How much of the text around such a quote has to be there still. */
const known = 12;

/** Every stretch of white space as one space, with the place each character had. */
function squeeze(text: string): { text: string; places: number[] } {
  let squeezed = "";
  const places: number[] = [];
  for (const { 0: found, index } of text.matchAll(/\s+|\S/g)) {
    squeezed += /\s/.test(found) ? " " : found;
    places.push(index);
  }
  return { text: squeezed, places };
}

const isInWord = (before: string | undefined, after: string | undefined) =>
  [before, after].every((character) => character !== undefined && /[\p{L}\p{M}\p{N}_\u200c]/u.test(character));

function sharedEnd(a: string, b: string): number {
  let length = 0;
  while (length < Math.min(a.length, b.length) && a.at(-1 - length) === b.at(-1 - length)) length++;
  return length;
}
function sharedStart(a: string, b: string): number {
  let length = 0;
  while (length < Math.min(a.length, b.length) && a[length] === b[length]) length++;
  return length;
}

/**
 * Finds quotes in the lesson as it is now (ADR 10): first in their own step, then in all of them. Between
 * equal quotes the text around decides. Gives null rather than a place that may be about something else.
 */
export function quoteFinder(steps: readonly { title: string; text: string }[]): (saved: Quote) => Place | null {
  // Once for all quotes: this is the slow part.
  const written = steps.map(({ title, text }) => ({ title, ...squeeze(text) }));

  return (saved) => {
    const quote = squeeze(saved.quote).text.trim();
    if (!quote) return null;
    const before = squeeze(saved.before).text;
    const after = squeeze(saved.after).text;
    const all = before.length + after.length;
    const startsInWord = isInWord(before.at(-1), quote[0]);
    const endsInWord = isInWord(quote.at(-1), after[0]);

    const found = written.map(({ title, text, places }) => {
      const isLongEnough = title === saved.stepTitle && quote.length >= longEnough;
      let best: { from: number; to: number; shared: number } | null = null;
      for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
        const end = at + quote.length;
        if (isInWord(text[at - 1], quote[0]) !== startsInWord || isInWord(quote.at(-1), text[end]) !== endsInWord) continue;
        const shared = sharedEnd(before, text.slice(0, at)) + sharedStart(after, text.slice(end));
        const isSure = isLongEnough || (all ? shared >= Math.min(known, all) : quote === text.trim());
        if (!isSure || (best && best.shared >= shared)) continue;
        best = { from: places[at] ?? 0, to: (places[end - 1] ?? 0) + 1, shared };
      }
      return best;
    });
    const own = written.findIndex(({ title }, step) => title === saved.stepTitle && found[step]);
    const most = Math.max(...found.map((place) => place?.shared ?? -1));
    const step = own >= 0 ? own : found.findIndex((place) => place?.shared === most);
    const place = found[step];
    return place ? { step, from: place.from, to: place.to } : null;
  };
}

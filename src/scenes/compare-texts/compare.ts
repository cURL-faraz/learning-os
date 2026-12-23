import { count, inDigits } from "@/words";

export interface TextCount {
  label: string;
  tokens: number;
}

/** From here on, "1.5 times as many" says more than the number of extra tokens does. */
const fewestTimes = 1.5;

/** Compares each text with the one that takes the fewest tokens, one sentence for each. Empty texts are left out. */
export function compareCounts(counts: readonly TextCount[]): string[] {
  const filled = counts.filter(({ tokens }) => tokens > 0);
  const [first, ...rest] = filled;
  if (!first) return [];
  const fewest = rest.reduce((least, next) => (next.tokens < least.tokens ? next : least), first);
  return filled
    .filter((text) => text !== fewest)
    .map(({ label, tokens }) => {
      const more = tokens - fewest.tokens;
      if (more === 0) return `${label}: ${count(tokens, "token")}, as many as ${fewest.label}.`;
      // The two counts come last: "instead of 1, 5 times" would read as 1.5.
      const both = `${inDigits(tokens)} instead of ${inDigits(fewest.tokens)}`;
      if (tokens / fewest.tokens < fewestTimes) return `${label}: ${inDigits(more)} more ${more === 1 ? "token" : "tokens"} than ${fewest.label}, ${both}.`;
      const tenths = Math.round((tokens * 10) / fewest.tokens);
      const about = tenths * fewest.tokens === tokens * 10 ? "" : "about ";
      return `${label}: ${about}${inDigits(tenths / 10)} times as many tokens as ${fewest.label}, ${both}.`;
    });
}

/** Shown when there is nothing to compare. It names no limit: one emoji can take as much room as ten letters. */
export function askFor(tooLong: number): string {
  if (tooLong === 0) return "Write something in two fields to compare them.";
  return tooLong === 1
    ? "1 text is too long to compare. Only its start is counted, so make it shorter."
    : `${tooLong} texts are too long to compare. Only their starts are counted, so make them shorter.`;
}

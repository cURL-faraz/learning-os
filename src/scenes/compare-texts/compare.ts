import { count } from "@/words";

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
      if (more === 0) return `${label}: as many tokens as ${fewest.label}.`;
      if (tokens / fewest.tokens < fewestTimes) return `${label}: ${more} more ${more === 1 ? "token" : "tokens"} than ${fewest.label}.`;
      const tenths = Math.round((tokens * 10) / fewest.tokens);
      const about = tenths * fewest.tokens === tokens * 10 ? "" : "about ";
      return `${label}: ${about}${tenths / 10} times as many tokens as ${fewest.label}, ${more} more.`;
    });
}

/** What screen readers hear: the counts, then the comparison. */
export const inWords = (counts: readonly TextCount[], sentences: readonly string[]) =>
  [...counts.map(({ label, tokens }) => `${label}: ${count(tokens, "token")}.`), ...sentences].join(" ");

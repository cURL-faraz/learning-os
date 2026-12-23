/** Text beyond this many UTF-16 units is not cut, so that typing stays fast. */
const longestCut = 1000;
const characters = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Characters as a reader counts them: 👋🏽 is one. */
export const countCharacters = (text: string) => [...characters.segment(text)].length;

/** The start of a text, by default the part that the scene cuts into tokens. It never ends inside a character. */
export function startOf(text: string, longest = longestCut): string {
  if (text.length <= longest) return text;
  // One character can have any number of accents. Such a one is cut, too.
  const end = characters.segment(text.slice(0, longest + 100)).containing(longest)?.index ?? 0;
  return text.slice(0, end === 0 ? longest : end).toWellFormed();
}

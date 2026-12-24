// Finds words in texts, in the browser. Capitals, accents, vowel signs and the ways to write a Persian
// letter or digit make no difference. Pure.

/** Written in more than one way, on Arabic and Persian keyboards. */
const sameLetter: Record<string, string> = { ي: "ی", ى: "ی", ك: "ک", ة: "ه", \u06d5: "ه", \u06c1: "ه", ß: "ss" };
/** The hamza can sit on any of these, or its seat is written alone: «مسئله» and «مساله», «رئیس» and «رییس». */
const seats: Record<string, string> = { ا: "[ائ]", و: "[وئ]", ی: "[یئ]", ئ: "[ئایو]" };
const joiner = "\u200c";
/** Accents and vowel signs, the long line in Persian words, and signs without a width, such as the half space. */
const ignored = /[\p{M}\p{Cf}\u0640]/u;

interface Folded {
  text: string;
  /** Where each character came from. */
  from: number[];
}

/** The half space makes no difference in a text. In a search it is kept, because a text may have a space there. */
function fold(text: string, hasJoiners = false): Folded {
  let folded = "";
  const from: number[] = [];
  let at = 0;
  for (const character of text) {
    const parts = character === "ئ" ? character : character.normalize("NFKD").toLowerCase().normalize("NFKD");
    for (const part of parts) {
      if (ignored.test(part) && !(hasJoiners && part === joiner)) continue;
      const code = part.charCodeAt(0);
      const digit = code >= 0x660 && code <= 0x669 ? code - 0x660 : code >= 0x6f0 && code <= 0x6f9 ? code - 0x6f0 : null;
      const same = digit === null ? (sameLetter[part] ?? part) : String(digit);
      folded += same;
      from.push(...Array.from({ length: same.length }, () => at));
    }
    at += character.length;
  }
  return { text: folded, from };
}

/** The words of a search, each once. */
export const wordsOf = (query: string): string[] => [...new Set(fold(query, true).text.split(/\s+/).map((word) => word.replace(/^\u200c+|\u200c+$/g, "")).filter(Boolean))];

export interface Piece {
  text: string;
  isMatch: boolean;
}
interface Range {
  from: number;
  to: number;
}

function merge(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const { from, to } of ranges.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  return merged;
}

/** A text that is made ready once, and then searched at each key press. */
export interface Searchable {
  text: string;
  folded: Folded;
}
export const prepare = (text: string): Searchable => ({ text, folded: fold(text) });

const patterns = new Map<string, RegExp>();
/** Finds a word of `wordsOf` in a folded text. */
function patternOf(word: string): RegExp {
  let pattern = patterns.get(word);
  if (!pattern) {
    const source = word.replace(/\u200c+|[.*+?^${}()|[\]\\/]|[اویئ]/g, (sign) => (sign.startsWith(joiner) ? "\\s?" : (seats[sign] ?? `\\${sign}`)));
    pattern = new RegExp(source, "g");
    patterns.set(word, pattern);
  }
  return pattern;
}

export const hasWord = ({ folded }: Searchable, word: string) => folded.text.search(patternOf(word)) >= 0;

/** Every place of the words. */
function find({ text, folded }: Searchable, words: readonly string[]): Range[] {
  const found: Range[] = [];
  for (const word of words) {
    for (const { 0: match, index: at } of folded.text.matchAll(patternOf(word))) {
      const last = at + match.length - 1;
      // With the accents that follow the last letter.
      let end = folded.from[last + 1] ?? text.length;
      if (end === folded.from[last]) end += String.fromCodePoint(text.codePointAt(end) ?? 0).length;
      const written = text.slice(folded.from[at], end);
      found.push({ from: folded.from[at] ?? 0, to: end - (/[\p{Cf}]+$/u.exec(written)?.[0].length ?? 0) });
    }
  }
  return merge(found);
}

function cut(text: string, matches: readonly Range[], { from, to }: Range): Piece[] {
  const pieces: Piece[] = [];
  let at = from;
  for (const match of matches) {
    if (match.to <= from || match.from >= to) continue;
    pieces.push({ text: text.slice(at, match.from), isMatch: false }, { text: text.slice(match.from, match.to), isMatch: true });
    at = match.to;
  }
  return [...pieces, { text: text.slice(at, to), isMatch: false }].filter(({ text }) => text);
}

/** The whole text, with the words marked. */
export const markWords = (searchable: Searchable, words: readonly string[]): Piece[] =>
  cut(searchable.text, find(searchable, words), { from: 0, to: searchable.text.length });

const around = 60;

/** The first place of each word with some text around it, cut between words. */
export function showWords(searchable: Searchable, words: readonly string[]): Piece[] {
  const { text } = searchable;
  const matches = find(searchable, words);
  const firsts = words.flatMap((word) => find(searchable, [word]).slice(0, 1));
  const windows = merge(
    (firsts.length ? firsts : [{ from: 0, to: 0 }]).map(({ from, to }) => {
      const start = Math.max(from - around, 0);
      const end = Math.min(to + around, text.length);
      const before = start === 0 ? "" : text.slice(start, from);
      const after = end === text.length ? "" : text.slice(to, end);
      return { from: start && start + Math.max(before.search(/\s/) + 1, 0), to: after ? to + (/^[^]*(?=\s)/.exec(after)?.[0].length ?? after.length) : end };
    }),
  );
  return windows.flatMap((window, index) => {
    const pieces = cut(text, matches, window);
    if (window.from > 0) pieces.unshift({ text: index ? " … " : "… ", isMatch: false });
    if (window.to < text.length && index === windows.length - 1) pieces.push({ text: " …", isMatch: false });
    return pieces;
  });
}

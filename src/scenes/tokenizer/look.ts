import { count } from "@/words";

export type Mark = "space" | "tab" | "line break";

/** What a learner sees of a token, from its first byte to its last. */
export type Look =
  | { kind: "text"; text: string }
  | { kind: "mark"; mark: Mark; count: number }
  /** A character that shows nothing on its own. */
  | { kind: "code"; code: string }
  /** Only a part of a character, so there is nothing to draw but the bytes. */
  | { kind: "bytes"; bytes: string[]; of: string; total: number };

const marks = new Map<string, Mark>([
  [" ", "space"],
  ["\t", "tab"],
  ["\n", "line break"],
]);
const blank = /^[\s\p{C}\p{Z}\p{Variation_Selector}]$/u;
/** Joins or parts the letters beside it, as Persian and emoji need. */
const joiner = /^[\u200c\u200d\p{Variation_Selector}]$/u;
/** What people call the invisible characters that turn up most. Persian writes with the first. */
const plainNames = new Map([
  ["U+200C", "half-space"],
  ["U+200D", "joiner"],
  ["U+00A0", "fixed space"],
]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

const codeOf = (character: string) => `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
const isBlank = (character: string) => blank.test(character);

/** `tokens` are neighbours that together hold whole characters. */
export function lookOf(tokens: readonly Uint8Array[]): Look[][] {
  const looks = tokens.map((): Look[] => []);
  const owners = tokens.flatMap((bytes, token) => Array.from(bytes, () => token));
  const all = Uint8Array.from(tokens.flatMap((bytes) => [...bytes]));
  let at = 0;
  for (const character of decoder.decode(all)) {
    const bytes = encoder.encode(character);
    const holders = Map.groupBy(bytes.keys(), (i) => owners[at + i] ?? 0);
    for (const [token, places] of holders) {
      const look = looks[token];
      if (!look) continue;
      if (holders.size === 1) addCharacter(look, character);
      else {
        const hex = places.map((i) => (bytes[i] ?? 0).toString(16).toUpperCase().padStart(2, "0"));
        look.push({ kind: "bytes", bytes: hex, of: isBlank(character) ? codeOf(character) : character, total: bytes.length });
      }
    }
    at += bytes.length;
  }
  return looks;
}

function addCharacter(look: Look[], character: string) {
  const last = look.at(-1);
  const mark = marks.get(character);
  if (mark) {
    if (last?.kind === "mark" && last.mark === mark) last.count++;
    else look.push({ kind: "mark", mark, count: 1 });
  } else if (isBlank(character) && !(last?.kind === "text" && joiner.test(character))) {
    look.push({ kind: "code", code: codeOf(character) });
  } else if (last?.kind === "text") last.text += character;
  else look.push({ kind: "text", text: character });
}

/** Keeps right-to-left text from changing the order of the English words around it. */
export const isolate = (text: string) => (/^[\0-\x7f]*$/.test(text) ? text : `\u2068${text}\u2069`);

/** A plain name if there is one, else the code. */
export const plainName = (code: string) => plainNames.get(code) ?? code;

/** Names one character in a sentence; one that shows nothing goes by its code in `Look`. */
const inWords = (character: string) => (plainNames.has(character) ? `a ${plainName(character)} (${character})` : isolate(character));

/** The same in words. */
export function nameOf(looks: readonly Look[]): string {
  return looks
    .map((look) => {
      switch (look.kind) {
        case "text":
          return `“${isolate(look.text)}”`;
        case "mark":
          return count(look.count, look.mark);
        case "code":
          return inWords(look.code);
        case "bytes":
          return `${look.bytes.length} of the ${look.total} bytes of ${inWords(look.of)}: ${look.bytes.join(" ")}`;
      }
    })
    .join(", ");
}

const list = new Intl.ListFormat("en-GB");

/** Explains what a learner cannot see from the token itself. */
export function explain(looks: readonly Look[]): string {
  const parts = looks.filter((look) => look.kind === "bytes");
  if (parts.length > 0) {
    const held = looks.map((look) => {
      if (look.kind === "bytes") return `${look.bytes.length} of the ${look.total} bytes of ${inWords(look.of)}`;
      return look.kind === "mark" && look.count === 1 ? `a ${look.mark}` : nameOf([look]);
    });
    const areAllVisible = parts.every(({ of }) => !of.startsWith("U+"));
    if (parts.length === looks.length && areAllVisible) return `It holds only ${list.format(held)}, so it shows no whole character.`;
    const broken = [...new Set(parts.map(({ of }) => (plainNames.has(of) ? `the ${plainName(of)}` : isolate(of))))];
    const only = parts.length === looks.length ? "only " : "";
    return `It holds ${only}${list.format(held)}, so ${list.format(broken)} ${broken.length === 1 ? "is" : "are"} not whole here.`;
  }
  const unseen = looks.find((look) => look.kind === "code");
  if (unseen) {
    const name = inWords(unseen.code);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} shows nothing on its own.`;
  }
  const [first] = looks;
  return looks.length > 1 && first?.kind === "mark" ? `The ${first.mark} in front belongs to it.` : "";
}

/** Whether text runs from right to left. As in a text field, its first letter decides. */
export function isRightToLeft(text: string): boolean {
  const letter = /\p{L}/u.exec(text)?.[0];
  return letter !== undefined && /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u.test(letter);
}

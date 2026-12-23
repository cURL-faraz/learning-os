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
          return look.code;
        case "bytes":
          return `${look.bytes.length} of the ${look.total} bytes of ${isolate(look.of)}: ${look.bytes.join(" ")}`;
      }
    })
    .join(", ");
}

/** Whether text runs from right to left. As in a text field, its first letter decides. */
export function isRightToLeft(text: string): boolean {
  const letter = /\p{L}/u.exec(text)?.[0];
  return letter !== undefined && /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u.test(letter);
}

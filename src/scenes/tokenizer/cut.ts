import { countCharacters, startOf } from "./limit";
import { lookOf, type Look } from "./look";
import type { Part, Piece, Tokenizer } from "./tokenizer";

export interface Cut {
  text: string;
  /** The start of a long text, or all of it. */
  shown: string;
  characters: number;
  pieces: readonly Piece[];
  tokens: readonly (Part & { pieceIndex: number; looks: readonly Look[] })[];
}

export function cutText(text: string, tokenizer: Tokenizer): Cut {
  const shown = startOf(text);
  const pieces = tokenizer.cut(shown);
  const parts = pieces.flatMap((piece, pieceIndex) => piece.tokens.map((token) => ({ ...token, pieceIndex })));
  const looks = lookOf(parts.map(({ bytes }) => bytes));
  return { text, shown, characters: countCharacters(shown), pieces, tokens: parts.map((part, i) => ({ ...part, looks: looks[i] ?? [] })) };
}

import { useId, useMemo, useState } from "react";
import { count } from "@/words";
import { pieceColours } from "../kit";
import { Control } from "./control";
import { Cutting } from "./cutting";
import { countCharacters, startOf } from "./limit";
import { isolate, isRightToLeft, lookOf, type Look } from "./look";
import { TokenBlock } from "./token-block";
import type { Tokenizer } from "./tokenizer";

/** With more tokens than this, the keyboard gets a way past them. */
const fewTokens = 12;

/** The tokens of a text, and on request what is in one and how its piece was cut. */
export function Result({ text, tokenizer }: { text: string; tokenizer: Tokenizer }) {
  const [picked, setPicked] = useState<{ text: string; index: number }>();
  const [isOpen, setIsOpen] = useState(false);
  const afterId = useId();
  const { shown, tokens, pieces } = useMemo(() => {
    const shown = startOf(text);
    const pieces = tokenizer.cut(shown);
    const parts = pieces.flatMap((piece, pieceIndex) => piece.tokens.map((token) => ({ ...token, pieceIndex })));
    const looks = lookOf(parts.map(({ bytes }) => bytes));
    return { shown, pieces, tokens: parts.map((part, i) => ({ ...part, looks: looks[i] ?? [] })) };
  }, [text, tokenizer]);

  // A token that was picked in another text means nothing in this one.
  const selected = picked?.text === text ? picked.index : undefined;
  const token = selected === undefined ? undefined : tokens[selected];
  // Without a choice, show the piece where most happens.
  const most = Math.max(...pieces.map((piece) => piece.tokens.length));
  const pieceIndex = token?.pieceIndex ?? pieces.findIndex((piece) => piece.tokens.length === most);
  const piece = pieces[pieceIndex];
  const characters = countCharacters(shown);

  return (
    <>
      <div>
        <p role="status" className="text-2xl font-semibold tracking-tight">
          {count(tokens.length, "token")}, {count(characters, "character")}
        </p>
        <p className="text-muted text-sm">
          Cut by <span className="font-mono">o200k_base</span>, the tokenizer of GPT-4o.
        </p>
      </div>
      {shown.length < text.length && (
        <p>This text is long, so only its first {characters} characters are cut here. The rest stays in the field.</p>
      )}
      {tokens.length > fewTokens && (
        <a href={`#${afterId}`} className="sr-only focus:not-sr-only">
          Skip the tokens
        </a>
      )}
      {tokens.length > 0 && (
        <ol
          dir={isRightToLeft(shown) ? "rtl" : "ltr"}
          aria-label="Tokens"
          className="flex max-h-[22.5rem] flex-wrap gap-x-5 gap-y-5 overflow-y-auto pt-3 pr-5 pb-2 pl-1"
        >
          {tokens.map(({ id, looks }, i) => (
            <li key={i} className="max-w-full">
              <TokenBlock
                number={i + 1}
                id={id}
                looks={looks}
                colour={pieceColours[i % pieceColours.length] ?? pieceColours[0]}
                isSelected={i === selected}
                onSelect={() => {
                  setPicked({ text, index: i });
                }}
              />
            </li>
          ))}
        </ol>
      )}
      <p id={afterId} tabIndex={-1} aria-live="polite" className="max-w-[60ch] outline-none">
        {token && selected !== undefined
          ? `Token ${selected + 1} is ${count(token.bytes.length, "byte")}. ${describe(token.looks)}The model gets only its id, ${token.id}.`
          : tokens.length > 0
            ? "The model gets only the ids, the numbers under the blocks. Tap a token to read more."
            : "Type something to see its tokens."}
      </p>
      {piece && (
        <div className="space-y-4">
          <Control
            isExpanded={isOpen}
            onPress={() => {
              setIsOpen(!isOpen);
            }}
          >
            See how it was cut
          </Control>
          {isOpen && (
            <Cutting
              key={`${pieceIndex} ${piece.text}`}
              piece={piece.text}
              before={tokens.findIndex((token) => token.pieceIndex === pieceIndex)}
              tokenizer={tokenizer}
            />
          )}
        </div>
      )}
    </>
  );
}

/** Explains what a learner cannot see from the block itself. */
function describe(looks: readonly Look[]): string {
  const part = looks.find((look) => look.kind === "bytes");
  if (part) return `It holds only ${part.bytes.length} of the ${part.total} bytes of ${isolate(part.of)}, so it shows no whole character. `;
  const unseen = looks.find((look) => look.kind === "code");
  if (unseen) return `${unseen.code} is a character that shows nothing on its own. `;
  const [first] = looks;
  if (looks.length > 1 && first?.kind === "mark") return `The ${first.mark} in front belongs to it. `;
  return "";
}

import { memo, useId } from "react";
import { count } from "@/words";
import { pieceColours } from "../kit";
import type { Cut } from "./cut";
import { Cutting, pieceToShow } from "./cutting";
import { explain, isRightToLeft } from "./look";
import { Spoken } from "../kit/spoken";
import { TokenBlock } from "./token-block";
import type { Tokenizer } from "./tokenizer";

/** With more tokens than this, the keyboard gets a way past them. */
const fewTokens = 12;

/** Which tokenizer the counts come from: another one can give other counts. */
export function CutBy() {
  return (
    <p className="text-muted text-sm">
      Cut by <span className="font-mono">o200k_base</span>, the tokenizer of GPT-4o.
    </p>
  );
}

/** How many tokens a text is. */
export function Total({ cut: { text, shown, characters, tokens } }: { cut: Cut }) {
  const total = `${count(tokens.length, "token")}, ${count(characters, "character")}`;
  return (
    <>
      <div>
        <p className="text-2xl font-semibold tracking-tight">{total}</p>
        <Spoken text={total} />
        <CutBy />
      </div>
      {shown.length < text.length && (
        <p>This text is long, so only its first {characters} characters are cut here. The rest stays in the field.</p>
      )}
    </>
  );
}

interface TokensProps {
  cut: Cut;
  selected: number | undefined;
  onSelect: (index: number) => void;
  /** Tells several lists in one scene apart. */
  name?: string;
  /** Explains the ids while no token is picked. */
  hasHint?: boolean;
}

/** The tokens of a text, and on request what is in one. */
export const Tokens = memo(function Tokens({ cut: { shown, tokens }, selected, onSelect, name = "Tokens", hasHint = true }: TokensProps) {
  const afterId = useId();
  const token = selected === undefined ? undefined : tokens[selected];
  return (
    <>
      {tokens.length > fewTokens && (
        <a href={`#${afterId}`} className="sr-only focus:not-sr-only">
          Skip the tokens
        </a>
      )}
      {tokens.length > 0 && (
        <ol
          dir={isRightToLeft(shown) ? "rtl" : "ltr"}
          aria-label={name}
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
                  onSelect(i);
                }}
              />
            </li>
          ))}
        </ol>
      )}
      <p id={afterId} tabIndex={-1} aria-live="polite" className="max-w-[60ch] outline-none">
        {token && selected !== undefined
          ? [`Token ${selected + 1} is ${count(token.bytes.length, "byte")}.`, explain(token.looks), `The model gets only its id, ${token.id}.`].filter(Boolean).join(" ")
          : tokens.length > 0
            ? hasHint && "The model gets only the ids, the numbers under the blocks. Tap a token to read more."
            : "Type something to see its tokens."}
      </p>
    </>
  );
});

interface MergesProps {
  cut: Cut;
  selected: number | undefined;
  tokenizer: Tokenizer;
  isMain: boolean;
}

/** Never lets an element get lower again, so that the field below it does not jump while the learner types. */
function keepHeight(element: HTMLElement | null) {
  if (!element) return undefined;
  const observer = new ResizeObserver(() => {
    element.style.minHeight = `${element.offsetHeight}px`;
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
  };
}

/** How one piece of a text was cut: the piece of the selected token, or else a good one to follow. */
export const Merges = memo(function Merges({ cut: { pieces, tokens }, selected, tokenizer, isMain }: MergesProps) {
  const pieceIndex = (selected === undefined ? undefined : tokens[selected]?.pieceIndex) ?? pieceToShow(pieces);
  const piece = pieces[pieceIndex];
  if (!piece && !isMain) return null;
  return (
    // Without a piece, the words are at the end of the space that is kept, right above the field.
    <div ref={isMain ? keepHeight : undefined} className={piece ? "space-y-4" : "grid content-end"}>
      {piece ? (
        <Cutting
          key={`${pieceIndex} ${piece.text}`}
          piece={piece.text}
          isOnlyPiece={pieces.length === 1}
          before={tokens.findIndex((token) => token.pieceIndex === pieceIndex)}
          tokenizer={tokenizer}
          isMain={isMain}
        />
      ) : (
        <p>Type a word to see its merges.</p>
      )}
    </div>
  );
});

import type { PieceColour } from "../kit";
import { nameOf, type Look } from "./look";
import { TokenLook } from "./token-look";

interface Props {
  number: number;
  id: number;
  looks: readonly Look[];
  colour: PieceColour;
  isSelected: boolean;
  onSelect: () => void;
}

/** One token as a block. It is HTML, not SVG, so that long text wraps and right-to-left text shapes itself. */
export function TokenBlock({ number, id, looks, colour, isSelected, onSelect }: Props) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      className="group max-w-full cursor-pointer text-center"
    >
      <span className={`relative block min-h-14 border px-3 pt-1 pb-2 ${colour.front} ${colour.edge}`}>
        {/* The top and the end, at the 30° of the isometric floor: 8 up and 14 across. */}
        <span className={`absolute -top-[9px] -left-px block h-2 w-[calc(100%+2px)] origin-bottom-left -skew-x-60 opacity-55 ${colour.side}`} />
        <span className={`absolute -top-px -right-[15px] block h-[calc(100%+2px)] w-3.5 origin-left -skew-y-30 ${colour.side}`} />
        <span className="block text-xs">
          <span className="sr-only">Token </span>
          {number}
          <span className="sr-only">: {nameOf(looks)}, id </span>
        </span>
        <span className="block text-xl leading-snug font-medium">
          <TokenLook looks={looks} />
        </span>
      </span>
      <span className="text-muted group-aria-pressed:text-ink mt-1 block font-mono text-[0.8125rem] underline-offset-4 group-aria-pressed:underline">
        {id}
      </span>
    </button>
  );
}

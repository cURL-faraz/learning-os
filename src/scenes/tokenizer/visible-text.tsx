import { memo } from "react";
import { count } from "@/words";
import { countCharacters, startOf } from "./limit";
import { lookOf } from "./look";
import { MarkIcon, TokenLook } from "./token-look";

/** The marks of a text, in the order and direction that a text field gives it. They cannot be copied: only the real text can. */
export function MarkedText({ text, className }: { text: string; className: string }) {
  const looks = lookOf([new TextEncoder().encode(text)])[0] ?? [];
  return (
    <span dir="auto" className={`select-none ${className}`}>
      <TokenLook looks={looks} isRunning />
    </span>
  );
}

/** What is in the field, with every space, tab and line break as a mark. A line of its own, so it never has to match the field letter by letter. */
export const VisibleText = memo(function VisibleText({ text }: { text: string }) {
  const shown = startOf(text);
  return (
    <div className="mb-3 px-3.5">
      <MarkedText text={shown} className="mb-1 line-clamp-6 min-h-7 text-lg" />
      <p className="text-muted text-sm">
        <span>{count(countCharacters(text), "character")}</span>
        {shown.includes(" ") && (
          <span>
            . Each <MarkIcon mark="space" /> <span className="sr-only">mark</span> is a space.
          </span>
        )}
      </p>
    </div>
  );
});

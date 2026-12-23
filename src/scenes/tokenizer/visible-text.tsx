import { memo } from "react";
import { count } from "@/words";
import { countCharacters, startOf } from "./limit";
import { lookOf } from "./look";
import { MarkIcon, TokenLook } from "./token-look";

/** With more UTF-16 units than this, the line below the field would push the tokens off the screen. */
const longestLine = 200;

/** The marks of a text, in the order and direction that a text field gives it. Who copies them gets the real text. */
export function MarkedText({ text, className }: { text: string; className: string }) {
  const looks = lookOf([new TextEncoder().encode(text)])[0] ?? [];
  return (
    <span dir="auto" className={className}>
      <TokenLook looks={looks} isRunning />
    </span>
  );
}

/** What is in the field, with every space, tab and line break as a mark. A line of its own, so it never has to match the field letter by letter. */
export const VisibleText = memo(function VisibleText({ text }: { text: string }) {
  const shown = startOf(text, longestLine);
  return (
    <div className="mb-3 px-3.5">
      <MarkedText text={shown} className="mb-1 block min-h-7 text-lg" />
      <p className="text-muted text-sm">
        <span>{count(countCharacters(text), "character")}</span>.
        {shown.includes(" ") && (
          <span>
            {" "}
            Each <MarkIcon mark="space" /> <span className="sr-only">mark</span> is a space.
          </span>
        )}
        {shown.length < text.length && <span> Only the first {countCharacters(shown)} are shown here.</span>}
      </p>
    </div>
  );
});

import { plainName, type Look, type Mark } from "./look";

/** Each mark is drawn in a box of 12 by 12, so no font has to have it. */
export const markPaths: Record<Mark, string> = {
  space: "M1.5 6v3.5h9V6",
  tab: "M1 6h8M6 3l3 3-3 3M11 2.5v7",
  "line break": "M10.5 2v5h-9M4.5 4l-3 3 3 3",
};
const mostMarks = 12;

interface Props {
  looks: readonly Look[];
  /** A whole text instead of one token: its words keep the order they have in a text field, and who copies it gets
      the real characters. A line break is a mark only: the text runs on after it. */
  isRunning?: boolean;
}

/** Draws text with its spaces, tabs and line breaks as marks. Hidden from screen readers; see `nameOf`. */
export function TokenLook({ looks, isRunning = false }: Props) {
  return (
    <span aria-hidden="true" className={`whitespace-pre-wrap ${isRunning ? "wrap-anywhere" : "break-all"}`}>
      {looks.map((look, i) => {
        switch (look.kind) {
          case "text":
            return isRunning ? <span key={i}>{look.text}</span> : <bdi key={i}>{look.text}</bdi>;
          case "mark":
            return isRunning ? <RealMarks key={i} mark={look.mark} count={look.count} /> : <Marks key={i} mark={look.mark} count={look.count} />;
          case "code":
            return (
              <span key={i} dir="ltr" className="inline-block rounded border border-dashed border-current px-1 font-mono text-[0.75em]">
                <span className="select-none">{plainName(look.code)}</span>
                {isRunning && String.fromCodePoint(parseInt(look.code.slice(2), 16))}
              </span>
            );
          case "bytes":
            return (
              <span key={i} dir="ltr" className="inline-block rounded border border-dashed border-current px-1 font-mono text-[0.75em]">
                {look.bytes.join(" ")}
              </span>
            );
        }
      })}
    </span>
  );
}

const characters: Record<Mark, string> = { space: " ", tab: "\t", "line break": "\n" };

/** Every mark lies over its real character, which is what gets selected and copied. */
function RealMarks({ mark, count }: { mark: Mark; count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <span key={i} className="relative inline-block w-[calc(0.7em+2px)] whitespace-pre">
      <span className="absolute inset-x-0 bottom-0"><MarkIcon mark={mark} /></span>
      {characters[mark]}
    </span>
  ));
}

function Marks({ mark, count }: { mark: Mark; count: number }) {
  const drawn = count > mostMarks ? 1 : count;
  return (
    <>
      {Array.from({ length: drawn }, (_, i) => (
        <MarkIcon key={i} mark={mark} />
      ))}
      {count > drawn && <span dir="ltr" className="font-mono text-[0.8em]"> ×{count}</span>}
    </>
  );
}

export function MarkIcon({ mark }: { mark: Mark }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="mx-px inline-block size-[0.7em] fill-none stroke-current align-[-0.12em]" strokeWidth="1.75">
      <path d={markPaths[mark]} />
    </svg>
  );
}

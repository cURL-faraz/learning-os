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
  /** A whole text instead of one token: its words keep the order and the line breaks they have in a text field. */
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
            return <Marks key={i} mark={look.mark} count={look.count} />;
          case "code":
            return (
              <span key={i} dir="ltr" className="inline-block rounded border border-dashed border-current px-1 font-mono text-[0.75em]">
                {plainName(look.code)}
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

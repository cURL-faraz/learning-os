interface Props {
  code: string;
  /** The first and the last line that just ran. With it, the lines have numbers. */
  current?: readonly [number, number] | undefined;
  isNumbered?: boolean;
}

/** Code to read, not to edit. A line that is too long goes on below, further in than it starts, so none is hidden. */
export function CodeLines({ code, current, isNumbered = false }: Props) {
  return (
    <pre className={`font-mono text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap ${isNumbered ? "py-2" : "border-line bg-surface rounded-lg border p-3"}`}>
      {code.trimEnd().split("\n").map((line, index) => {
        const start = line.length - line.trimStart().length;
        const inset = `${Math.min(start + 2, 16)}ch`;
        if (!isNumbered) {
          return (
            <span key={index} className="block" style={{ paddingLeft: inset, textIndent: `-${inset}` }}>
              {line === "" ? <br /> : line}
            </span>
          );
        }
        const number = index + 1;
        const isCurrent = current !== undefined && number >= current[0] && number <= current[1];
        return (
          <span
            key={index}
            aria-current={isCurrent && number === current[0] ? "step" : undefined}
            className={`grid grid-cols-[1.25rem_2.25ch_minmax(0,1fr)] gap-x-2 border-l-4 pr-3 ${isCurrent ? "border-focus bg-line" : "border-transparent"}`}
          >
            <span aria-hidden="true" className="text-focus pl-1">
              {isCurrent && number === current[0] && (
                <svg viewBox="0 0 12 12" className="mt-[0.35rem] size-3 fill-current"><path d="M2 1l9 5-9 5z" /></svg>
              )}
            </span>
            <span aria-hidden="true" className={`text-right select-none ${isCurrent ? "text-ink font-semibold" : "text-muted"}`}>{number}</span>
            {/* The spaces at the start are padding here: in a narrow box a line could break right after them. */}
            <span className="block min-w-0" style={{ paddingLeft: `${Math.min(start, 32) + 2}ch`, textIndent: "-2ch" }}>
              {line === "" ? <br /> : line.trimStart()}
            </span>
          </span>
        );
      })}
    </pre>
  );
}

/** Code to read, not to edit. A line that is too long goes on below, further in than it starts, so none is hidden. */
export function CodeLines({ code }: { code: string }) {
  return (
    <pre className="border-line bg-surface rounded-lg border p-3 font-mono text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
      {code.trimEnd().split("\n").map((line, index) => {
        const inset = `${Math.min(line.length - line.trimStart().length + 2, 16)}ch`;
        return (
          <span key={index} className="block" style={{ paddingLeft: inset, textIndent: `-${inset}` }}>
            {line === "" ? <br /> : line}
          </span>
        );
      })}
    </pre>
  );
}

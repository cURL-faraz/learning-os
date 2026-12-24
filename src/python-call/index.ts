/** The first call in Python code of something that the solution defines, such as `double(2)`. */
export function callIn(code: string, solution: string): string | null {
  const names = [...solution.matchAll(/^(?:async\s+)?(?:def|class)\s+(\w+)/gm)].map(([, name]) => name);
  if (!names.length) return null;
  const start = new RegExp(`(?<![\\w.])(?:${names.join("|")})\\s*\\(`, "u").exec(withoutTexts(code));
  if (!start) return null;
  const end = closingBracket(withoutTexts(code), start.index);
  return end === null ? null : code.slice(start.index, end + 1).replace(/\s*\n\s*/g, " ");
}

/** The code with every text and comment blanked, so that brackets and names in them do not count. */
function withoutTexts(code: string): string {
  return code.replace(/("""|''')[^]*?\1|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#.*/g, (text) => "_".repeat(text.length));
}

function closingBracket(code: string, from: number): number | null {
  let open = 0;
  for (let index = from; index < code.length; index++) {
    if ("([{".includes(code.charAt(index))) open++;
    else if (")]}".includes(code.charAt(index)) && --open === 0) return index;
  }
  return null;
}

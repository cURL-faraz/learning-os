/** Gives the line of each offset. Offsets must rise, so that the text is passed over only once. */
export function lineReader(text: string, firstLine: number): (offset: number) => number {
  let line = firstLine;
  let end = text.indexOf("\n");
  return (offset) => {
    while (end !== -1 && end < offset) {
      line += 1;
      end = text.indexOf("\n", end + 1);
    }
    return line;
  };
}

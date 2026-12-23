import { fileURLToPath } from "node:url";
import { openSync, type Font } from "fontkit";

// The real font, so a board measures its text as the browser will draw it.
const font = openSync(fileURLToPath(new URL("./font/excalifont-latin.woff2", import.meta.url))) as Font;

/** Excalidraw's line height and baseline for this font. */
export const lineHeight = 1.25;
export const baseline = (lineHeight - (font.ascent - font.descent) / font.unitsPerEm) / 2 + font.ascent / font.unitsPerEm;

/** The font has no visible space, so boards draw this one by hand. */
export const visibleSpace = "␣";
export const visibleSpaceWidth = 0.5;

export function measure(text: string, size: number): number {
  const drawn = text.split(visibleSpace);
  const units = drawn.reduce((sum, run) => sum + (run ? font.layout(run).advanceWidth : 0), 0);
  return (units / font.unitsPerEm + (drawn.length - 1) * visibleSpaceWidth) * size;
}

/** Characters that would fall back to another font. */
export function missingCharacters(text: string): string[] {
  return [...new Set(text)].filter(
    (character) => character !== "\n" && character !== visibleSpace && !font.hasGlyphForCodePoint(character.codePointAt(0) ?? 0),
  );
}

export function wrap(text: string, size: number, width: number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && measure(longer, size) > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return [...lines, line];
  });
}

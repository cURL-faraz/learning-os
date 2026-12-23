import { checkLayout, warnAbout } from "./check";
import { readDescription, type Problem } from "./description";
import { toExcalidraw } from "./excalidraw";
import { layOut } from "./arrange";
import { toSvg } from "./svg";

export interface BoardFiles {
  id: string;
  excalidraw: string;
  light: string;
  dark: string;
}

/** Turns a board description into its files, or says what is wrong with it. Same text in, same bytes out. A warning does not stop a board. */
export function generateBoard(yaml: string): { files?: BoardFiles; problems: Problem[]; warnings: Problem[] } {
  const { description, problems } = readDescription(yaml);
  if (!description) return { problems, warnings: [] };
  const layout = layOut(description);
  const flaws = checkLayout(layout);
  if (flaws.length) return { problems: flaws, warnings: [] };
  return {
    files: { id: layout.id, excalidraw: toExcalidraw(layout), light: toSvg(layout, "light"), dark: toSvg(layout, "dark") },
    problems: [],
    warnings: warnAbout(layout),
  };
}

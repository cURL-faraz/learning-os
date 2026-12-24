export interface Range {
  from: number;
  to: number;
}

/** Far more than a learner marks at once. */
const longest = 10_000;

/** Without the white space at both ends, or null when nothing is left. */
export function trimRange(text: string, { from, to }: Range): Range | null {
  const picked = text.slice(from, to);
  const start = from + picked.length - picked.trimStart().length;
  const end = start + picked.trim().length;
  return end > start && end - start <= longest ? { from: start, to: end } : null;
}

const numberOf = (value: string | undefined) => Number(value ?? 0);
const blockOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-from]");

/** How many characters of the step's text come before this point, which is inside the block. */
function positionOf(block: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(node, offset);
  return Math.min(numberOf(block.dataset["from"]) + before.toString().length, numberOf(block.dataset["to"]));
}

/**
 * What is selected of the step's text. A selection has to start in that text: one that starts in a scene,
 * a board or a question gives null. One that ends there counts up to the last text before it.
 */
export function readSelection(text: string): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount || !blockOf(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  const blocks = [...document.querySelectorAll<HTMLElement>("[data-from]")].filter((block) => range.intersectsNode(block) && block.checkVisibility());
  const [first, last] = [blocks[0], blocks.at(-1)];
  if (!first || !last) return null;
  const from = first.contains(range.startContainer) ? positionOf(first, range.startContainer, range.startOffset) : numberOf(first.dataset["from"]);
  const to = last.contains(range.endContainer) ? positionOf(last, range.endContainer, range.endOffset) : numberOf(last.dataset["to"]);
  return trimRange(text, { from, to });
}

import type { Box, Point } from "./geometry";

/** The part of the drawing that shows, in board units. */
export function viewBox(view: HTMLElement, svg: SVGSVGElement, boardWidth: number): Box {
  const [outer, drawn] = [view.getBoundingClientRect(), svg.getBoundingClientRect()];
  const scale = drawn.width / boardWidth;
  // A small drawing is centred in its view, so it can start to the right of it or below.
  const x = (outer.left + view.clientLeft - drawn.left) / scale;
  const y = (outer.top + view.clientTop - drawn.top) / scale;
  return { x, y, w: view.clientWidth / scale, h: view.clientHeight / scale };
}

/** Scrolls so that a place on the board is in the middle, as far as that goes. */
export function lookAt(view: HTMLElement, svg: SVGSVGElement, boardWidth: number, { x, y }: Point, behavior: ScrollBehavior = "auto") {
  const scale = svg.getBoundingClientRect().width / boardWidth;
  view.scrollTo({ left: x * scale - view.clientWidth / 2, top: y * scale - view.clientHeight / 2, behavior });
}


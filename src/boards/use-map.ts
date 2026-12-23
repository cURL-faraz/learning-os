import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { centre, type Point } from "./geometry";
import { phone } from "./phone";
import { lookAt, viewBox } from "./view-box";

/** Screen pixels per board unit: beyond these, a drawing only gets coarse. */
export const largestScale = 1.15;
const largestZoom = 2;
const zoomStep = 1.5;

interface Place {
  view: RefObject<HTMLDivElement | null>;
  svg: RefObject<SVGSVGElement | null>;
  board: { width: number; height: number };
  isMap: boolean;
}

/** The whole map's size and place in its view. It opens readable, not whole; `fit` shows all of it. */
export function useMap({ view, svg, board, isMap }: Place) {
  const { width, height } = board;
  const [room, setRoom] = useState({ w: 0, h: 0 });
  /** What the learner asked for. The view limits it, so that it stays right when the screen turns. */
  const [zoom, setZoom] = useState<number>();
  /** What was in the middle before the zoom changed. */
  const middle = useRef<Point>(undefined);
  const dragged = useRef<{ x: number; y: number }>(undefined);

  // Again when the map opens or closes, because that can change the width of the view and its greatest height.
  useLayoutEffect(() => {
    const element = view.current;
    if (!element) return;
    const measure = () => {
      const border = 2 * element.clientLeft;
      // Not clientWidth, which a scrollbar makes smaller. A pixel less, or rounding brings a scrollbar.
      const w = Math.floor(element.getBoundingClientRect().width - border) - 1;
      const h = Math.floor(parseFloat(getComputedStyle(element).maxHeight) - border) - 1;
      setRoom((known) => (known.w === w && known.h === h ? known : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [isMap, view]);

  const fitting = Math.min(room.w / width, room.h / height, largestScale);
  const opening = Math.max(fitting, phone.usual);
  const scale = Math.max(fitting, Math.min(zoom ?? opening, largestZoom));

  useLayoutEffect(() => {
    // A drag that the closing cut short is over.
    dragged.current = undefined;
    if (isMap) view.current?.scrollTo({ left: 0, top: 0, behavior: "instant" });
  }, [isMap, view]);
  useLayoutEffect(() => {
    if (isMap && middle.current && view.current && svg.current) lookAt(view.current, svg.current, width, middle.current, "instant");
    middle.current = undefined;
  }, [isMap, scale, svg, view, width]);

  function zoomTo(next: number) {
    if (view.current && svg.current) middle.current = centre(viewBox(view.current, svg.current, width));
    setZoom(next);
  }

  return {
    canZoomIn: scale < largestZoom,
    canZoomOut: scale > fitting,
    /** There is more of it than the view shows. */
    isWider: width * scale > room.w + 1,
    isHigher: height * scale > room.h + 1,
    zoomIn: () => { zoomTo(Math.min(scale * zoomStep, largestZoom)); },
    zoomOut: () => { zoomTo(Math.max(scale / zoomStep, fitting)); },
    fit: () => { zoomTo(0); },
    reset: () => { setZoom(undefined); },
    drawingWidth: width * scale,
    /** The same at every zoom, so that the buttons below stay where they are. */
    viewHeight: height * opening + 2,
    /** A finger scrolls the view by itself; a mouse has to drag it. */
    drag: {
      onPointerDown: ({ pointerType, button, pointerId, clientX, clientY, currentTarget }: PointerEvent<HTMLElement>) => {
        if (pointerType !== "mouse" || button !== 0) return;
        currentTarget.setPointerCapture(pointerId);
        dragged.current = { x: clientX, y: clientY };
      },
      onPointerMove: ({ clientX, clientY, currentTarget }: PointerEvent<HTMLElement>) => {
        if (!dragged.current) return;
        currentTarget.scrollBy({ left: dragged.current.x - clientX, top: dragged.current.y - clientY, behavior: "instant" });
        dragged.current = { x: clientX, y: clientY };
      },
      onLostPointerCapture: () => { dragged.current = undefined; },
    },
  };
}

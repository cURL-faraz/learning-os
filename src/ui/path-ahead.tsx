import { slabFaces } from "./isometric";

/** `past` is behind you, `now` is where you stand, `ahead` is still to come. */
export type SlabLook = "past" | "now" | "ahead";

const UNIT = 86;
const SIDE = 0.84;
const HEIGHT = 0.2;
/** Half the width of one slab, and half of its top's height, in pixels. */
const [HALF_WIDTH, HALF_HEIGHT] = [SIDE * Math.cos(Math.PI / 6) * UNIT, (SIDE / 2) * UNIT];
const MARGIN = 4;

const empty: readonly SlabLook[] = ["now", "ahead", "ahead", "ahead", "ahead", "ahead"];

/** Where slab `index` stands on the floor, nearest first: two to the right, two to the left, and again. */
function place(index: number): { x: number; y: number } {
  const pairs = Math.floor(index / 4) * 2;
  const rest = index % 4;
  return { x: -pairs - Math.max(rest - 2, 0), y: -pairs - Math.min(rest, 2) };
}

/** A path of slabs that winds away from you. Without `slabs` it is an empty roadmap. */
export function PathAhead({ slabs = empty, className = "" }: { slabs?: readonly SlabLook[]; className?: string }) {
  const places = slabs.map((look, index) => ({ look, ...place(index) }));
  const across = places.map(({ x, y }) => (x - y) * Math.cos(Math.PI / 6) * UNIT);
  const up = Math.min(...places.map(({ x, y }) => ((x + y) / 2) * UNIT));
  const left = Math.min(...across) - HALF_WIDTH - MARGIN;
  const right = Math.max(...across) + HALF_WIDTH + MARGIN;
  const top = up - HEIGHT * UNIT - MARGIN;
  const bottom = 2 * HALF_HEIGHT + MARGIN;
  return (
    <svg viewBox={[left, top, right - left, bottom - top].map(Math.round).join(" ")} className={className} aria-hidden="true">
      {places.toReversed().map(({ look, x, y }) => {
        const faces = slabFaces({ x, y, side: SIDE, height: look === "ahead" ? 0 : HEIGHT, unit: UNIT });
        if (look === "ahead") {
          return (
            <polygon
              key={`${x},${y}`}
              points={faces.top}
              className="stroke-edge fill-surface"
              strokeWidth="1.25"
              strokeDasharray="4 5"
              strokeLinejoin="round"
            />
          );
        }
        return (
          <g key={`${x},${y}`} className={look === "past" ? "fill-result" : "fill-focus"}>
            <polygon points={faces.top} />
            <polygon points={faces.left} className="opacity-70" />
            <polygon points={faces.right} className="opacity-45" />
          </g>
        );
      })}
    </svg>
  );
}

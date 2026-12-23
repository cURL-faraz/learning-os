// Where a layer's nodes stand on the winding path, in pixels at scale 1. Every bend follows one of the
// two directions of the isometric floor.

const ACROSS = 40;
const DOWN = 72;
/** Centre of the slab in the middle left column: room for the slab and for the path bending past it. */
const LEFT = 50;
const swing = [1, 2, 1, 0] as const;

/** On the floor's axes, going two pixels across takes about one down. */
const SLOPE = Math.tan(Math.PI / 6);

export const plate = { x: LEFT };

interface Point {
  x: number;
  y: number;
}
export interface PathShape {
  height: number;
  /** The centre of each node's slab. */
  nodes: Point[];
  /** `points` for the polyline that leads to each node, and one more that leads out of the layer. */
  legs: string[];
}

export function shapeOf(count: number): PathShape {
  const nodes = Array.from({ length: count }, (_, index) => ({
    x: LEFT + ACROSS * (swing[index % swing.length] ?? 0),
    y: DOWN * index + DOWN * 0.75,
  }));
  const start = { x: LEFT, y: 0 };
  const last = nodes.at(-1) ?? start;
  const end = { x: LEFT, y: last.y + DOWN * 0.75 };
  const stops = [start, ...nodes, end];
  const legs = stops.slice(1).map((to, index) => leg(stops[index] ?? start, to));
  return { height: end.y, nodes, legs };
}

/** One corner, always on the left: the labels are on the right. */
function leg(from: Point, to: Point): string {
  // Going left along one axis and then right along the other covers both distances.
  const leftwards = ((to.y - from.y) / SLOPE - (to.x - from.x)) / 2;
  const corner = { x: from.x - leftwards, y: from.y + leftwards * SLOPE };
  return [from, corner, to].map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

// How the winding path runs past a layer's nodes, in pixels at scale 1. Every bend follows one of the two
// directions of the isometric floor. A node whose title needs more room pushes the ones after it down,
// and the path covers that extra distance straight.

/** The least height of a node's row. */
export const ROW = 72;
/** From the top of a node's row to the path. */
export const PATH_IN_ROW = 35;
/** From one layer's edge to its first or last node. */
const EDGE = 54;
const ACROSS = 40;
/** Centre of the slab in the middle left column: room for the slab and for the path bending past it. */
export const LEFT = 50;
/** Width of the drawing. */
export const WIDTH = 160;
const swing = [1, 2, 1, 0] as const;

/** On the floor's axes, going two pixels across takes about one down. */
const SLOPE = Math.tan(Math.PI / 6);

/** Room above the first row and below the last one, so that the path meets the layer's edges. */
export const ABOVE = EDGE - PATH_IN_ROW;
export const BELOW = EDGE - (ROW - PATH_IN_ROW);

export interface Leg {
  height: number;
  /** `points` for a polyline that starts at the top. */
  points: string;
}

export interface PathShape {
  /** From the layer's top edge to its first node. */
  entry: Leg;
  /** Where each node stands from left to right, and the way from there to the next one, or out of the layer. */
  nodes: { x: number; leg: Leg }[];
}

export function shapeOf(count: number): PathShape {
  const xs = Array.from({ length: count }, (_, index) => LEFT + ACROSS * (swing[index % swing.length] ?? 0));
  return {
    entry: leg(LEFT, xs[0] ?? LEFT, EDGE),
    nodes: xs.map((x, index) => {
      const next = xs[index + 1];
      return { x, leg: next === undefined ? leg(x, LEFT, EDGE) : leg(x, next, ROW) };
    }),
  };
}

/** One corner, always on the left: the labels are on the right. */
function leg(from: number, to: number, height: number): Leg {
  // Going left along one axis and then right along the other covers both distances.
  const leftwards = (height / SLOPE - (to - from)) / 2;
  const stops = [[from, 0], [from - leftwards, leftwards * SLOPE], [to, height]] as const;
  return { height, points: stops.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ") };
}

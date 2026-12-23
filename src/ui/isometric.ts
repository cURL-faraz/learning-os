type Corner = readonly [x: number, y: number, z: number];

/** Places corners of the isometric floor on the screen. One unit on the floor is `unit` pixels. */
function project(unit: number, corners: readonly Corner[]): string {
  return corners
    .map(([x, y, z]) => {
      const across = (x - y) * Math.cos(Math.PI / 6) * unit;
      const down = ((x + y) / 2 - z) * unit;
      return `${across.toFixed(1)},${down.toFixed(1)}`;
    })
    .join(" ");
}

/** The three visible faces of a slab, each as `points` for a polygon. */
export interface SlabFaces {
  top: string;
  left: string;
  right: string;
}

/** A square slab with its back corner at `x`, `y` on the floor. All sizes are in floor units. */
export function slabFaces(slab: { x: number; y: number; side: number; height: number; unit: number }): SlabFaces {
  const { x, y, side, height: z, unit } = slab;
  const [right, near] = [x + side, y + side];
  return {
    top: project(unit, [[x, y, z], [right, y, z], [right, near, z], [x, near, z]]),
    left: project(unit, [[x, near, z], [right, near, z], [right, near, 0], [x, near, 0]]),
    right: project(unit, [[right, near, z], [right, y, z], [right, y, 0], [right, near, 0]]),
  };
}

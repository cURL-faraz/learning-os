/** A place on the isometric floor, `z` above it, in floor units. */
export type FloorPoint = readonly [x: number, y: number, z: number];

/** Where a place on the floor is on the screen. One unit on the floor is `unit` pixels. */
export function project(unit: number, [x, y, z]: FloorPoint): { x: number; y: number } {
  return { x: (x - y) * Math.cos(Math.PI / 6) * unit, y: ((x + y) / 2 - z) * unit };
}

const outline = (unit: number, corners: readonly FloorPoint[]) =>
  corners
    .map((corner) => project(unit, corner))
    .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

/** The three visible faces of a slab, each as `points` for a polygon. */
export interface SlabFaces {
  top: string;
  left: string;
  right: string;
}

/** A square slab with its back corner at `x`, `y` on the floor. All sizes are in floor units. */
export function slabFaces({ side, ...slab }: { x: number; y: number; side: number; height: number; unit: number }): SlabFaces {
  return blockFaces({ ...slab, width: side, depth: side });
}

/** The same for a block that is `width` long along x and `depth` along y. */
export function blockFaces(block: { x: number; y: number; width: number; depth: number; height: number; unit: number }): SlabFaces {
  const { x, y, width, depth, height: z, unit } = block;
  const [right, near] = [x + width, y + depth];
  return {
    top: outline(unit, [[x, y, z], [right, y, z], [right, near, z], [x, near, z]]),
    left: outline(unit, [[x, near, z], [right, near, z], [right, near, 0], [x, near, 0]]),
    right: outline(unit, [[right, near, z], [right, y, z], [right, y, 0], [right, near, 0]]),
  };
}

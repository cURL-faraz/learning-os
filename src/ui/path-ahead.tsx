/** Where each slab stands on the isometric floor, nearest first: right, then left, then right again. */
const slabs = [
  { x: 0, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: -2 },
  { x: -1, y: -2 },
  { x: -2, y: -2 },
  { x: -2, y: -3 },
];
const STEP = 86;
const SIDE = 0.84;
const HEIGHT = 0.2;

type Corner = readonly [x: number, y: number, z?: number];

function points(...corners: Corner[]): string {
  return corners
    .map(([x, y, z = 0]) => {
      const across = (x - y) * Math.cos(Math.PI / 6) * STEP;
      const down = ((x + y) / 2 - z) * STEP;
      return `${across.toFixed(1)},${down.toFixed(1)}`;
    })
    .join(" ");
}

function top(x: number, y: number, z = 0): string {
  return points([x, y, z], [x + SIDE, y, z], [x + SIDE, y + SIDE, z], [x, y + SIDE, z]);
}

/** The empty roadmap as a picture: one solid slab to stand on, the rest still to come. */
export function PathAhead({ className = "" }: { className?: string }) {
  const [, ...coming] = slabs;
  const near = SIDE;
  return (
    <svg viewBox="-66 -220 280 298" className={className} aria-hidden="true">
      <g className="stroke-edge fill-surface" strokeWidth="1.25" strokeDasharray="4 5" strokeLinejoin="round">
        {coming.toReversed().map(({ x, y }) => (
          <polygon key={`${x},${y}`} points={top(x, y)} />
        ))}
      </g>
      <g className="fill-focus">
        <polygon points={top(0, 0, HEIGHT)} />
        <polygon points={points([0, near, HEIGHT], [near, near, HEIGHT], [near, near], [0, near])} className="opacity-70" />
        <polygon points={points([near, near, HEIGHT], [near, 0, HEIGHT], [near, 0], [near, near])} className="opacity-45" />
      </g>
    </svg>
  );
}

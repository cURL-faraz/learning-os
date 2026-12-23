/** Where each slab stands on the isometric floor: a winding path, nearest first. */
const slabs = [
  { x: 0, y: 5 },
  { x: 0, y: 3.4 },
  { x: 1.6, y: 3.4 },
  { x: 3.2, y: 3.4 },
  { x: 3.2, y: 1.8 },
  { x: 3.2, y: 0.2 },
];
const SIDE = 1.2;
const HEIGHT = 0.22;
const UNIT = 46;

function corner(x: number, y: number, z = 0): string {
  const across = (x - y) * Math.cos(Math.PI / 6) * UNIT;
  const down = ((x + y) / 2 - z) * UNIT;
  return `${across.toFixed(1)},${down.toFixed(1)}`;
}

/** The empty roadmap as a picture: one solid slab to stand on, the rest still to come. */
export function PathAhead({ className = "" }: { className?: string }) {
  const [first, ...coming] = slabs;
  return (
    <svg viewBox="-210 -8 370 208" className={className} aria-hidden="true">
      <g className="stroke-edge fill-none" strokeWidth="1.25" strokeDasharray="4 5" strokeLinejoin="round">
        {coming.toReversed().map(({ x, y }) => (
          <polygon key={`${x},${y}`} points={top(x, y, 0)} />
        ))}
      </g>
      {first && <SolidSlab {...first} />}
    </svg>
  );
}

function top(x: number, y: number, z: number): string {
  return [corner(x, y, z), corner(x + SIDE, y, z), corner(x + SIDE, y + SIDE, z), corner(x, y + SIDE, z)].join(" ");
}

function SolidSlab({ x, y }: { x: number; y: number }) {
  const [right, front, left] = [
    [x + SIDE, y],
    [x + SIDE, y + SIDE],
    [x, y + SIDE],
  ] as const;
  const side = (a: readonly [number, number], b: readonly [number, number]) =>
    [corner(...a, HEIGHT), corner(...b, HEIGHT), corner(...b), corner(...a)].join(" ");
  return (
    <g className="fill-focus">
      <polygon points={top(x, y, HEIGHT)} />
      <polygon points={side(left, front)} className="opacity-70" />
      <polygon points={side(front, right)} className="opacity-45" />
    </g>
  );
}

import { useEffect, useRef } from "react";
import { project, type FloorPoint } from "@/ui";
import { Block, Cable, Floor, Label, MovingItem, UNIT, type PieceColour } from "../kit";
import type { Look } from "./look";
import { markPaths } from "./token-look";

export interface StagePart {
  /** Place of its first byte in the piece. */
  start: number;
  length: number;
  id: number;
  looks: readonly Look[];
  colour: PieceColour;
}

interface Props {
  parts: readonly StagePart[];
  byteCount: number;
  /** Text from right to left lies along the other side of the floor, and so reads the right way. */
  isRightToLeft: boolean;
  joined: number | undefined;
  /** The first of the two parts that join next. */
  next: number | undefined;
  /** The last step undid a merge, so the pair that came apart matters most. */
  isBack: boolean;
  label: string;
}

// In floor units.
const CELL = 0.62;
const GAP = 0.2;
const DEPTH = 0.9;
const HEIGHT = 1;
const EDGE = 0.4;
const slope = { x: Math.cos(Math.PI / 6), y: 0.5 };

/** A piece as a row of blocks, one cell for each byte. */
export function Stage({ parts, byteCount, isRightToLeft, joined, next, isBack, label }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const point = (along: number, across: number, up: number): FloorPoint =>
    isRightToLeft ? [across, along, up] : [along, across, up];
  const area = (along: number, across: number, length: number, breadth: number) => {
    const [x, y] = point(along, across, 0);
    return isRightToLeft ? { x, y, width: breadth, depth: length } : { x, y, width: length, depth: breadth };
  };
  const from = (index: number) => (parts[index]?.start ?? 0) * CELL + index * GAP;
  const middle = (index: number, up: number) => point(from(index) + ((parts[index]?.length ?? 0) * CELL) / 2, DEPTH / 2, up);

  // Room for the longest row, the one of single bytes, so that the drawing keeps its size.
  const length = byteCount * CELL + (byteCount - 1) * GAP;
  const [far, near] = [-EDGE, length + EDGE];
  const across = (start: number, end: number, edge: number) => {
    const corners = [point(start, -edge, 0), point(start, DEPTH + edge, 0), point(end, -edge, 0), point(end, DEPTH + edge, 0)];
    const xs = corners.map((corner) => project(UNIT, corner).x);
    return [Math.min(...xs) - 6, Math.max(...xs) + 6] as const;
  };
  const [left, right] = across(far, near, EDGE);
  const width = right - left;
  const top = project(UNIT, point(far, 0, HEIGHT)).y - 34;
  const height = project(UNIT, point(near, DEPTH + EDGE, 0)).y + 4 - top;

  // What the learner has to see now: the block that was made or, at the start and on the way back, the pair that joins next.
  const pair = next === undefined ? [joined ?? 0] : [next, next + 1];
  const made = joined === undefined || isBack ? pair : [joined];
  const spanOf = (indexes: readonly number[]) => {
    const last = Math.max(...indexes);
    return across(from(Math.min(...indexes)), from(last) + (parts[last]?.length ?? 0) * CELL, 0).map((x) => x - left);
  };
  const [madeStart = 0, madeEnd = 0] = spanOf(made);
  const [allStart = 0, allEnd = 0] = spanOf([...made, ...pair]);
  useEffect(() => {
    const box = frame.current?.getBoundingClientRect();
    const drawing = frame.current?.firstElementChild?.getBoundingClientRect();
    if (!box || !drawing) return;
    const [start, end] = allEnd - allStart <= box.width ? [allStart, allEnd] : [madeStart, madeEnd];
    // How far each end is from its side of the frame. If both cannot fit, the end that is read first wins.
    const toStart = drawing.left + start - box.left;
    const toEnd = drawing.left + end - box.right;
    const by = isRightToLeft ? Math.max(toEnd, Math.min(toStart, 0)) : Math.min(toStart, Math.max(toEnd, 0));
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    frame.current?.scrollBy({ left: by, behavior: isStill ? "instant" : "smooth" });
    // The number of parts changes with every step, even when the places do not.
  }, [parts.length, madeStart, madeEnd, allStart, allEnd, isRightToLeft]);

  return (
    <div ref={frame} role="group" aria-label="Drawing" tabIndex={0} dir={isRightToLeft ? "rtl" : "ltr"} className="overflow-x-auto">
      <svg role="img" aria-label={label} viewBox={`${left} ${top} ${width} ${height}`} width={width} height={height} className="mx-auto block max-w-none">
        <Floor {...area(far, -EDGE, near - far, DEPTH + 2 * EDGE)} />
        {parts.map((part, index) => (
          <MovingItem key={part.start} to={point(from(index), 0, 0)}>
            <Block {...area(0, 0, part.length * CELL, DEPTH)} height={HEIGHT} colour={part.colour} front={isRightToLeft ? "right" : "left"} />
            <FrontText part={part} isRightToLeft={isRightToLeft} at={project(UNIT, point(0, DEPTH, HEIGHT / 2))} />
          </MovingItem>
        ))}
        {next !== undefined && <Cable from={middle(next, HEIGHT)} to={middle(next + 1, HEIGHT)} />}
        {joined !== undefined && joined !== next && joined - 1 !== next && <Label at={middle(joined, HEIGHT + 0.45)}>{parts[joined]?.id}</Label>}
      </svg>
    </div>
  );
}

const bytesIn = (look: Look) => {
  switch (look.kind) {
    case "text":
      return new TextEncoder().encode(look.text).length;
    case "mark":
      return look.count;
    case "code":
      return new TextEncoder().encode(String.fromCodePoint(parseInt(look.code.slice(2), 16))).length;
    case "bytes":
      return look.bytes.length;
  }
};

/** What a part holds, written on the front of its block, each byte above its own cell. */
function FrontText({ part, isRightToLeft, at }: { part: StagePart; isRightToLeft: boolean; at: { x: number; y: number } }) {
  const starts = part.looks.map((_, i) => part.looks.slice(0, i).reduce((sum, look) => sum + bytesIn(look), 0));
  const cell = (byte: number) => (byte + 0.5) * CELL * UNIT * (isRightToLeft ? -1 : 1);
  return (
    <g transform={`matrix(${slope.x} ${isRightToLeft ? -slope.y : slope.y} 0 1 ${at.x} ${at.y})`} className="fill-ink font-mono" textAnchor="middle">
      {part.looks.map((look, i) => {
        const first = starts[i] ?? 0;
        const centre = cell(first + (bytesIn(look) - 1) / 2);
        switch (look.kind) {
          case "text":
            return /^[\0-\x7f]*$/.test(look.text) ? (
              <text key={i} x={Array.from(look.text, (_, letter) => cell(first + letter)).join(" ")} y="5.5" fontSize="17">
                {look.text}
              </text>
            ) : (
              <text key={i} x={centre} y="6" fontSize="18">
                {look.text}
              </text>
            );
          case "mark":
            return Array.from({ length: look.count }, (_, mark) => (
              <path
                key={`${i} ${mark}`}
                d={markPaths[look.mark]}
                transform={`translate(${cell(first + mark) - 6} -4)`}
                className="stroke-ink fill-none"
                strokeWidth="1.75"
              />
            ));
          case "code":
            return (
              <text key={i} x={centre} y="4" fontSize="11">
                {look.code}
              </text>
            );
          case "bytes":
            return look.bytes.map((byte, place) => (
              <text key={`${i} ${place}`} x={cell(first + place)} y="4" fontSize="12">
                {byte}
              </text>
            ));
        }
      })}
    </g>
  );
}

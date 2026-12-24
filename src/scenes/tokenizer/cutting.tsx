import { useMemo, useState, type ReactNode } from "react";
import { count } from "@/words";
import { pieceColours } from "../kit";
import { Control } from "../kit/control";
import { isRightToLeft, lookOf, nameOf } from "./look";
import { Stage, type StagePart } from "./stage";
import { TokenLook } from "./token-look";
import type { MergeStep, Part, Piece, Tokenizer } from "./tokenizer";

/** More bytes than this do not fit in a drawing one can follow. */
const mostBytes = 32;

/** The piece to show when the learner chose none: of those one can follow, the one where most happens. */
export function pieceToShow(pieces: readonly Piece[]): number {
  const all = pieces.map(({ tokens }, index) => ({ index, tokens: tokens.length, bytes: tokens.reduce((sum, { bytes }) => sum + bytes.length, 0) }));
  const good = all.filter(({ bytes }) => bytes >= 2 && bytes <= mostBytes).sort((a, b) => b.tokens - a.tokens || b.bytes - a.bytes);
  return (good[0] ?? all.sort((a, b) => b.tokens - a.tokens)[0])?.index ?? -1;
}

interface Props {
  piece: string;
  /** Tokens before this piece, so that blocks keep the colours they have in the whole text. */
  before: number;
  tokenizer: Tokenizer;
  /** This is what the scene is for, so what to press comes first and is on the screen at once. */
  isMain: boolean;
}

/** Shows how the tokenizer cuts one piece, merge by merge. */
export function Cutting({ piece, isOnlyPiece, before, tokenizer, isMain }: Props & { isOnlyPiece: boolean }) {
  const bytes = new TextEncoder().encode(piece);
  const byteCount = bytes.length;
  const looks = lookOf([bytes])[0] ?? [];
  const canStep = byteCount > 1 && byteCount <= mostBytes;
  const title = (
    <p dir={isRightToLeft(piece) ? "rtl" : "ltr"} className="text-xl font-medium">
      <span className="sr-only">Piece: {nameOf(looks)}</span>
      <TokenLook looks={looks} />
    </p>
  );
  return (
    <>
      {!(isMain && canStep) && title}
      {byteCount > mostBytes ? (
        <p>This piece is too long to show step by step. {isOnlyPiece ? "Type" : "Pick"} a shorter one.</p>
      ) : byteCount === 1 ? (
        <p>This piece is a single byte, so there is nothing to join.</p>
      ) : (
        <Steps piece={piece} byteCount={byteCount} before={before} tokenizer={tokenizer} isMain={isMain} title={title} />
      )}
    </>
  );
}

function Steps({ piece, byteCount, before, tokenizer, isMain, title }: Props & { byteCount: number; title: ReactNode }) {
  const [at, setAt] = useState(0);
  const [isBack, setIsBack] = useState(false);
  const steps = useMemo(() => tokenizer.steps(piece), [tokenizer, piece]);
  const last = steps.length - 1;
  const step = steps[at];
  const tokens = steps[last]?.parts ?? [];
  if (!step) return null;

  const parts = layOut(step.parts, tokens, before);
  const name = (index: number) => nameOf(parts[index]?.looks ?? []);
  const next = steps[at + 1]?.joined;

  const stage = (
    <Stage
      parts={parts}
      byteCount={byteCount}
      isRightToLeft={isRightToLeft(piece)}
      joined={step.joined}
      next={next}
      isBack={isBack}
      label={`${count(parts.length, "block")}: ${parts.map((_, i) => name(i)).join("; ")}`}
    />
  );
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <Control
        isOff={at === 0}
        onPress={() => {
          setAt(at - 1);
          setIsBack(true);
        }}
      >
        Previous merge
      </Control>
      <Control
        isOff={at === last}
        onPress={() => {
          setAt(at + 1);
          setIsBack(false);
        }}
      >
        Next merge
      </Control>
    </div>
  );

  return (
    <>
      {/* However long the words above the scene are, the buttons stay on a phone's screen. */}
      {isMain && controls}
      {isMain && title}
      <p className="text-muted max-w-[60ch]">
        {isMain ? "Press Next merge to join two neighbours" : "Neighbours join, two at a time"}. Of all pairs that are tokens, the one with the lowest id goes first.
      </p>
      {stage}
      {!isMain && controls}
      <div aria-live="polite" className="min-h-[4.7em] max-w-[60ch]">
        <p className="text-muted text-sm">
          {at} of {count(last, "merge")}
        </p>
        <p>{describe(step, name, byteCount, piece)}</p>
        {at === last ? (
          <p>No neighbours can join any more. This piece is now {count(tokens.length, "token")}.</p>
        ) : (
          next !== undefined && (
            <p>
              Next: {name(next)} and {name(next + 1)}.
            </p>
          )
        )}
      </div>
    </>
  );
}

/** Each part with its place in the piece and the colour of the token it ends up in. */
function layOut(parts: readonly Part[], tokens: readonly Part[], before: number): StagePart[] {
  const looks = lookOf(parts.map(({ bytes }) => bytes));
  const owners = tokens.flatMap(({ bytes }, token) => Array.from(bytes, () => token));
  let end = 0;
  return parts.map(({ bytes, id }, i) => {
    const start = end;
    end += bytes.length;
    const colour = pieceColours[(before + (owners[start] ?? 0)) % pieceColours.length] ?? pieceColours[0];
    return { start, length: bytes.length, id, looks: looks[i] ?? [], colour };
  });
}

function describe({ joined, parts }: MergeStep, name: (index: number) => string, byteCount: number, piece: string): string {
  if (joined !== undefined) return `Joined: ${name(joined)} is token ${parts[joined]?.id}.`;
  const isPlain = piece.length === byteCount;
  return isPlain ? `Every one of the ${byteCount} characters starts alone.` : `The computer stores this as ${byteCount} bytes. Each byte starts alone.`;
}

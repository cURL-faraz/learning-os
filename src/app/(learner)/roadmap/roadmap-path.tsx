"use client";

import { useRef, useState } from "react";
import { PrimaryLink } from "@/ui";
import type { ShownLayer, ShownNode } from "./describe";
import { NodeDetails } from "./node-details";
import { shapeOf, plate } from "./path-shape";
import { Slab, SlabSymbols } from "./slabs";

/** Where the panel stands beside the path instead of coming up from the bottom. Same as `lg:`. */
const WIDE = "(min-width: 64rem)";
const px = (value: number) => `calc(${value.toFixed(1)}px * var(--scale))`;
const buttonId = (id: string) => `node-${id}`;

/** The path with its layers and nodes, and what is known about the chosen node. */
export function RoadmapPath({ layers, hereId }: { layers: ShownLayer[]; hereId: string | null }) {
  const nodes = layers.flatMap((layer) => layer.nodes);
  const here = nodes.find(({ id }) => id === hereId);
  const [chosenId, setChosenId] = useState(hereId);
  const chosen = nodes.find(({ id }) => id === chosenId) ?? here ?? nodes[0];
  const panel = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);

  const choose = (id: string) => {
    setChosenId(id);
    if (matchMedia(WIDE).matches) {
      // After React has put the new node in the panel.
      requestAnimationFrame(() => {
        panel.current?.scrollTo({ top: 0 });
        document.getElementById("panel-title")?.focus({ preventScroll: true });
      });
    } else if (!sheet.current?.open) sheet.current?.showModal();
  };
  const backToPath = () => document.getElementById(buttonId(chosen?.id ?? ""))?.focus();

  return (
    <div className="mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
      <SlabSymbols />
      <ol role="list" className="[--scale:1] sm:[--scale:1.2]">
        {layers.map((layer, index) => (
          <LayerOnPath
            key={layer.id}
            layer={layer}
            isLast={index === layers.length - 1}
            isOpen={layers.some(({ isHere }) => isHere) ? layer.isHere : index === layers.length - 1}
            hereId={hereId}
            chosenId={chosen?.id}
            onChoose={choose}
          />
        ))}
      </ol>

      {chosen && (
        <aside
          ref={panel}
          aria-labelledby="panel-title"
          onKeyDown={(event) => { if (event.key === "Escape") backToPath(); }}
          className="bg-surface border-line sticky top-6 hidden max-h-[calc(100dvh-3rem)] self-start overflow-y-auto rounded-2xl border p-6 lg:block"
        >
          <NodeDetails key={chosen.id} node={chosen} titleId="panel-title" onSelect={choose} />
          <button type="button" onClick={backToPath} className="sr-only focus:not-sr-only focus:mt-4 focus:min-h-11 focus:underline">
            Back to the path
          </button>
        </aside>
      )}

      {chosen && (
        <dialog
          ref={sheet}
          aria-labelledby="sheet-title"
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          className="bg-surface text-ink border-line backdrop:bg-paper/75 m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t lg:hidden"
        >
          <div className="px-5 pt-2 pb-8">
            <form method="dialog" className="flex justify-end">
              <button type="submit" className="text-muted hover:text-ink -mr-2 min-h-11 cursor-pointer px-2">
                Close
              </button>
            </form>
            <NodeDetails key={chosen.id} node={chosen} titleId="sheet-title" onSelect={choose} />
          </div>
        </dialog>
      )}

      {here?.lessonId && (
        <div className="bg-paper border-line sticky bottom-0 -mx-5 mt-6 flex items-center justify-between gap-4 border-t px-5 py-3 sm:-mx-8 sm:px-8 lg:hidden">
          <p className="min-w-0">
            <span className="block truncate font-semibold">{here.title}</span>
            <span className="text-muted block text-sm">{here.status}</span>
          </p>
          <PrimaryLink href={`/lessons/${here.lessonId}`}>{here.state === "started" ? "Resume" : "Start"}</PrimaryLink>
        </div>
      )}
    </div>
  );
}

interface LayerProps {
  layer: ShownLayer;
  isLast: boolean;
  isOpen: boolean;
  hereId: string | null;
  chosenId: string | undefined;
  onChoose: (id: string) => void;
}

function LayerOnPath({ layer, isLast, isOpen, hereId, chosenId, onChoose }: LayerProps) {
  const { title, progress, isDone, isHere, nodes } = layer;
  const { height, nodes: places, legs } = shapeOf(nodes.length);
  const isWalked = (index: number) => {
    const node = nodes[index];
    return node ? node.state === "done" || node.id === hereId : isDone;
  };
  return (
    <li>
      <details open={isOpen} className="group/layer">
        <summary className="hover:bg-surface relative flex cursor-pointer list-none items-center rounded-xl pr-3 transition-colors [&::-webkit-details-marker]:hidden">
          <span className="shrink-0" style={{ width: px(plate.x + 46) }}>
            <LayerPlate isDone={isDone} isHere={isHere} />
          </span>
          <span className="min-w-0 grow py-4">
            <h2 className={isHere ? "text-2xl font-semibold tracking-tight" : "text-lg font-semibold"}>{title}</h2>
            <span className="text-muted">{progress}</span>
          </span>
          <svg viewBox="0 0 20 20" className="text-muted ml-3 size-5 shrink-0 transition-transform group-open/layer:rotate-180" aria-hidden="true">
            <path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="relative" style={{ height: px(height) }}>
          <svg
            viewBox={`0 0 160 ${height}`}
            className="absolute top-0 left-0"
            style={{ width: px(160), height: px(height) }}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {legs.map((points, index) =>
              index === nodes.length && isLast ? null : (
                <polyline
                  key={index}
                  points={points}
                  className={isWalked(index) ? "stroke-focus" : "stroke-edge"}
                  strokeWidth={isWalked(index) ? 5 : 2}
                  strokeDasharray={isWalked(index) ? undefined : "2 7"}
                />
              ),
            )}
          </svg>
          <ol role="list">
            {nodes.map((node, index) => (
              <NodeOnPath
                key={node.id}
                node={node}
                place={places[index] ?? { x: 0, y: 0 }}
                isHere={node.id === hereId}
                isChosen={node.id === chosenId}
                onChoose={onChoose}
              />
            ))}
          </ol>
        </div>
      </details>
    </li>
  );
}

function NodeOnPath({ node, place, isHere, isChosen, onChoose }: {
  node: ShownNode;
  place: { x: number; y: number };
  isHere: boolean;
  isChosen: boolean;
  onChoose: (id: string) => void;
}) {
  const { id, title, status, state } = node;
  const isFaint = state === "coming" || state === "locked";
  return (
    <li>
      <button
        type="button"
        id={buttonId(id)}
        aria-current={isHere ? "step" : undefined}
        aria-pressed={isChosen}
        onClick={() => { onChoose(id); }}
        className="group absolute right-0 flex cursor-pointer items-center rounded-xl text-left"
        style={{ left: px(place.x - 40), top: px(place.y - 35), height: px(70) }}
      >
        <Slab state={state} className="h-full w-auto shrink-0 transition-transform group-hover:-translate-y-1" />
        <span className="group-hover:bg-surface group-aria-pressed:bg-surface rounded-lg px-2 py-1 leading-snug transition-colors">
          {isHere && <span className="text-focus block text-sm font-semibold">You are here</span>}
          <span className={isFaint ? "text-muted block" : "block font-medium"}>{title}</span>
          <span className="text-muted block text-sm">{status}</span>
        </span>
      </button>
    </li>
  );
}

/** A layer is a stack of thin slabs. */
function LayerPlate({ isDone, isHere }: { isDone: boolean; isHere: boolean }) {
  const look = isDone ? "fill-result stroke-paper" : isHere ? "fill-focus stroke-paper" : "fill-surface stroke-edge";
  return (
    <svg viewBox="0 0 96 72" className="block" style={{ width: px(96), height: px(72) }} aria-hidden="true">
      <g className={look} strokeWidth="1.4" strokeLinejoin="round">
        {[16, 8, 0].map((down) => (
          <path key={down} transform={`translate(${plate.x} ${13 + down})`} d="M0 0l30 17.3v5L0 39.6l-30-17.3v-5z" />
        ))}
      </g>
    </svg>
  );
}

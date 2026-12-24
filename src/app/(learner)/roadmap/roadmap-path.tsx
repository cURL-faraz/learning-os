"use client";

import { useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { PrimaryLink } from "@/ui";
import type { ShownLayer, ShownNode } from "./describe";
import { NodeDetails } from "./node-details";
import { ABOVE, BELOW, LEFT, PATH_IN_ROW, ROW, shapeOf, WIDTH, type Leg } from "./path-shape";
import { Slab, SlabSymbols } from "./slabs";

/** Where the panel stands beside the path instead of coming up from the bottom. Same as `lg:`. */
const WIDE = "(min-width: 64rem)";
const px = (value: number) => `calc(${value.toFixed(1)}px * var(--scale))`;
const buttonId = (id: string) => `node-${id}`;

/** The path with its layers and nodes, and what is known about the chosen node. */
export function RoadmapPath({ layers, hereId }: { layers: ShownLayer[]; hereId: string | null }) {
  const nodes = layers.flatMap((layer) => layer.nodes);
  const here = nodes.find(({ id }) => id === hereId);
  /** Null until the learner chooses one. It is kept while another depth leaves it out. */
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** Each layer the learner opened or folded, so that another depth leaves it as it was. The others follow where the learner is. */
  const [folds, setFolds] = useState<Readonly<Record<string, boolean>>>({});
  const chosen = nodes.find(({ id }) => id === chosenId) ?? here ?? nodes.at(-1);
  const panel = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const isLeavingPath = useRef(false);

  const choose = (id: string) => {
    setChosenId(id);
    const isWide = matchMedia(WIDE).matches;
    const wasOpen = sheet.current?.open;
    if (!isWide && !wasOpen) {
      sheet.current?.showModal();
      return;
    }
    // The button that was pressed may be gone, so the focus goes to the new node's title, after React
    // has put it there.
    requestAnimationFrame(() => {
      (isWide ? panel : sheet).current?.scrollTo({ top: 0 });
      document.getElementById(isWide ? "panel-title" : "sheet-title")?.focus({ preventScroll: true });
    });
  };
  const fold = (layerId: string, isOpen: boolean) => { setFolds((all) => ({ ...all, [layerId]: isOpen })); };
  const backToPath = () => {
    const button = document.getElementById(buttonId(chosen?.id ?? ""));
    // It can be in a folded layer when the learner came to it from another node.
    const details = button?.closest("details");
    const layer = layers.find((candidate) => candidate.nodes.some(({ id }) => id === chosen?.id));
    if (details && !details.open && layer) {
      // At once, as nothing in a folded layer takes the focus.
      details.open = true;
      fold(layer.id, true);
    }
    button?.focus();
  };
  const onSheetClosed = () => {
    if (!isLeavingPath.current) backToPath();
    isLeavingPath.current = false;
  };
  /** The page cannot be reached while the sheet is open, so it closes before the link is followed. */
  const leavePath = () => {
    isLeavingPath.current = true;
    sheet.current?.close();
  };

  return (
    <div className="mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
      <SlabSymbols />
      <ol role="list" className="[--scale:1] sm:[--scale:1.2]">
        {layers.map((layer, index) => (
          <LayerOnPath
            key={layer.id}
            layer={layer}
            isFirst={index === 0}
            isLast={index === layers.length - 1}
            isAfterDone={layers[index - 1]?.isDone ?? false}
            isOpen={folds[layer.id] ?? (layers.some(({ isHere }) => isHere) ? layer.isHere : index === layers.length - 1)}
            onFold={(isOpen) => { fold(layer.id, isOpen); }}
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
          onClose={onSheetClosed}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          className="bg-surface text-ink border-line backdrop:bg-paper/75 m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t lg:hidden"
        >
          <div className="px-5 pt-2 pb-8">
            <form method="dialog" className="flex justify-end">
              <button type="submit" className="text-muted hover:text-ink -mr-2 min-h-11 cursor-pointer px-2">
                Close
              </button>
            </form>
            <NodeDetails key={chosen.id} node={chosen} titleId="sheet-title" onSelect={choose} onLeave={leavePath} />
          </div>
        </dialog>
      )}

      {here?.lessonId && (
        <div className="bg-paper border-line sticky bottom-0 -mx-5 mt-6 flex items-center justify-between gap-4 border-t px-5 py-3 sm:-mx-8 sm:px-8 lg:hidden">
          <p className="min-w-0">
            <span dir="auto" className="block truncate font-semibold">{here.title}</span>
            <span className="text-muted block text-sm">{here.status}</span>
          </p>
          <PrimaryLink href={`/lessons/${here.lessonId}`}>{here.state === "started" ? "Resume" : "Start"}</PrimaryLink>
        </div>
      )}
    </div>
  );
}

/** The walked part of the path is a solid line, the rest a dashed one. */
const walked = "stroke-focus [stroke-width:5] [stroke-dasharray:none]";
const ahead = "stroke-edge [stroke-width:2] [stroke-dasharray:2_7]";
const walkedWhenOpen =
  "group-open/layer:stroke-focus group-open/layer:[stroke-width:5] group-open/layer:[stroke-dasharray:none]";
const line = {
  className: "pointer-events-none absolute overflow-visible",
  fill: "none",
  strokeLinejoin: "round",
  strokeLinecap: "round",
  "aria-hidden": true,
} as const;

/** A straight piece of the path. It is as tall as `style` says. */
function Straight({ look, ...place }: { look: string; style: CSSProperties }) {
  return (
    <svg {...line} width="1" {...place}>
      <line y2="100%" className={look} />
    </svg>
  );
}

function Bend({ leg: { height, points }, look, top }: { leg: Leg; look: string; top: string }) {
  return (
    <svg {...line} viewBox={`0 0 ${WIDTH} ${height}`} style={{ left: 0, top, width: px(WIDTH), height: px(height) }}>
      <polyline points={points} className={look} />
    </svg>
  );
}

interface LayerProps {
  layer: ShownLayer;
  isFirst: boolean;
  isLast: boolean;
  /** The layer before it is done, so the path up to here is walked. */
  isAfterDone: boolean;
  isOpen: boolean;
  /** Only when the learner does it. The browser's toggle event also comes when React opens or folds the layer. */
  onFold: (isOpen: boolean) => void;
  hereId: string | null;
  chosenId: string | undefined;
  onChoose: (id: string) => void;
}

function LayerOnPath({ layer, isFirst, isLast, isAfterDone, isOpen, onFold, hereId, chosenId, onChoose }: LayerProps) {
  const { title, progress, isDone, isHere, nodes } = layer;
  const { entry, nodes: places } = shapeOf(nodes.length);
  /** The path up to this node, or out of the layer. */
  const lookTo = (index: number) => {
    const node = nodes[index];
    const isWalked = node ? node.state === "done" || node.marker === "You are here" : isDone;
    return isWalked ? walked : ahead;
  };
  /** A click, or Enter or Space. */
  const onSummaryClick = (event: MouseEvent<HTMLElement>) => {
    const details = event.currentTarget.closest("details");
    if (!details) return;
    // The browser would do the same, but after React may have rendered: that would undo it.
    event.preventDefault();
    details.open = !details.open;
    onFold(details.open);
  };
  return (
    <li>
      <details open={isOpen} className="group/layer">
        <summary onClick={onSummaryClick} className="hover:bg-surface relative flex cursor-pointer list-none items-center rounded-xl pr-3 transition-colors [&::-webkit-details-marker]:hidden">
          {!isFirst && <Straight look={isAfterDone ? walked : ahead} style={{ left: px(LEFT), top: 0, height: "50%" }} />}
          <span className={isLast ? "hidden group-open/layer:contents" : "contents"}>
            <Straight
              look={isDone ? walked : `${ahead} ${lookTo(0) === walked ? walkedWhenOpen : ""}`}
              style={{ left: px(LEFT), top: "50%", height: "50%" }}
            />
          </span>
          <span className="relative shrink-0" style={{ width: px(LEFT + 46) }}>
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
        <div className="relative" style={{ paddingTop: px(ABOVE), paddingBottom: px(BELOW) }}>
          <Bend leg={entry} look={lookTo(0)} top="0" />
          <ol role="list">
            {nodes.map((node, index) => {
              const place = places[index];
              if (!place) return null;
              const isEnd = isLast && index === nodes.length - 1;
              return (
                <NodeOnPath
                  key={node.id}
                  node={node}
                  x={place.x}
                  leg={isEnd ? null : place.leg}
                  look={lookTo(index + 1)}
                  isHere={node.id === hereId}
                  isChosen={node.id === chosenId}
                  onChoose={onChoose}
                />
              );
            })}
          </ol>
        </div>
      </details>
    </li>
  );
}

function NodeOnPath({ node, x, leg, look, isHere, isChosen, onChoose }: {
  node: ShownNode;
  x: number;
  /** The way to the next node, or null where the path ends. */
  leg: Leg | null;
  look: string;
  isHere: boolean;
  isChosen: boolean;
  onChoose: (id: string) => void;
}) {
  const { id, title, topic, status, state, marker } = node;
  const isFaint = state === "coming" || state === "locked";
  return (
    // As tall as the label needs, so that labels never touch.
    <li className="relative" style={{ minHeight: px(ROW) }}>
      {leg && (
        <>
          <Straight look={look} style={{ left: px(x), top: px(PATH_IN_ROW), height: `calc(100% - ${px(ROW)})` }} />
          <Bend leg={leg} look={look} top={`calc(100% - ${px(ROW - PATH_IN_ROW)})`} />
        </>
      )}
      <button
        type="button"
        id={buttonId(id)}
        aria-current={isHere && state !== "coming" ? "step" : undefined}
        aria-pressed={isChosen}
        onClick={() => { onChoose(id); }}
        className="group relative flex cursor-pointer items-start rounded-xl text-left"
        style={{ marginLeft: px(x - 40), width: `calc(100% - ${px(x - 40)})` }}
      >
        <Slab state={state} className="h-[calc(70px*var(--scale))] w-auto shrink-0 transition-transform group-hover:-translate-y-1" />
        <span className="flex min-h-[calc(70px*var(--scale))] min-w-0 items-center py-2">
          <span
            data-label
            className="group-hover:bg-surface group-aria-pressed:bg-surface min-w-0 rounded-lg px-2 py-1 leading-snug wrap-anywhere transition-colors"
          >
            {marker && <span className="text-focus block text-sm font-semibold">{marker}</span>}
            <span dir="auto" className={isFaint ? "text-muted block" : "block font-medium"}>{title}</span>
            <span className="text-muted block text-sm">
              {topic && <><bdi>{topic}</bdi> · </>}
              {status}
            </span>
          </span>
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
          <path key={down} transform={`translate(${LEFT} ${13 + down})`} d="M0 0l30 17.3v5L0 39.6l-30-17.3v-5z" />
        ))}
      </g>
    </svg>
  );
}

"use client";

import { useEffect, useId, useState } from "react";
import type { SceneProps } from "@/content";
import { Spoken } from "../kit/spoken";
import type { SceneEvents } from "../registry";
import { Bars } from "./bars";
import { historyCost, limits } from "./history";
import { inDigits, tokens } from "./words";

/** The learner moves the number of calls and what each adds, and sees how the input grows when every call sends the whole history. */
export function HistoryCostScene({ calls: startCalls, tokensPerCall, shortTokensPerCall, onReady }: SceneProps["history-cost"] & SceneEvents) {
  const [calls, setCalls] = useState(startCalls);
  const [added, setAdded] = useState(tokensPerCall);
  const [isShort, setIsShort] = useState(false);
  useEffect(() => {
    onReady?.();
  }, [onReady]);

  const most = shortTokensPerCall !== undefined && isShort ? shortTokensPerCall : Infinity;
  const isKeptShort = most < added;
  const cost = historyCost(calls, Math.min(added, most));
  const full = historyCost(calls, added);
  const saved = full.total - cost.total;

  return (
    <section aria-label="What a growing history costs" className="space-y-5">
      <div>
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          <Amount name="Every call sends the whole history" value={cost.total} isMain />
          <Amount name="Each part sent once" value={cost.once} />
        </dl>
        <p className="mt-2">
          {calls === 1 ? "With one call there is nothing to send again." : `Old parts are sent again with every call, so it is ${cost.total / cost.once} times as many.`}
        </p>
        <Spoken text={`Every call sends the whole history: ${tokens(cost.total)}. Each part sent once: ${tokens(cost.once)}.`} />
      </div>
      <Bars
        sent={cost.sent}
        full={isKeptShort ? full.sent : undefined}
        canBeShort={shortTokensPerCall !== undefined}
        // Room to grow at first; past it, the scale grows with the bars.
        top={Math.max(limits.calls * tokensPerCall, calls * added)}
      />
      <div className="space-y-3">
        {/* Side by side, the option below them still shows on a small laptop. */}
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          <Slider name="Number of calls" value={calls} words={inDigits(calls)} min={1} max={limits.calls} step={1} onChange={setCalls} />
          <Slider
            name="Tokens each call adds"
            value={added}
            words={isKeptShort ? `${inDigits(added)}, kept to ${inDigits(most)}` : inDigits(added)}
            min={limits.fewestTokens}
            max={limits.mostTokens}
            step={limits.tokenStep}
            onChange={setAdded}
          />
        </div>
        {shortTokensPerCall !== undefined && (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={isShort}
                onChange={(event) => {
                  setIsShort(event.target.checked);
                }}
                className="accent-focus size-5 shrink-0"
              />
              <span className="font-medium">Keep tool results short</span>
            </label>
            <p role="status" className="text-muted pl-8">
              {saved > 0
                ? `This saves ${tokens(saved)}: ${inDigits(cost.total)} instead of ${inDigits(full.total)}.`
                : isShort
                  ? `Each call already adds no more than ${tokens(shortTokensPerCall)}, so nothing changes.`
                  : `Then a call adds at most ${tokens(shortTokensPerCall)}.`}
            </p>
          </div>
        )}
      </div>
      <p className="text-muted max-w-[60ch] text-sm">
        This counts input tokens sent. It is not a price. A shortened history sends fewer tokens, and caching can make the repeated ones cheaper.
      </p>
    </section>
  );
}

function Amount({ name, value, isMain = false }: { name: string; value: number; isMain?: boolean }) {
  return (
    <div>
      <dt className="text-muted text-sm">{name}</dt>
      <dd className={`text-2xl tracking-tight tabular-nums ${isMain ? "font-semibold" : ""}`}>{tokens(value)}</dd>
    </div>
  );
}

interface SliderProps {
  name: string;
  value: number;
  /** The value as a reader wants it. */
  words: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}

function Slider({ name, value, words, min, max, step, onChange }: SliderProps) {
  const id = useId();
  return (
    <div>
      <div className="flex flex-wrap justify-between gap-x-4">
        <label htmlFor={id} className="font-medium">
          {name}
        </label>
        <span aria-hidden="true" className="tabular-nums">
          {words}
        </span>
      </div>
      <input
        id={id}
        type="range"
        value={value}
        aria-valuetext={words}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          onChange(event.target.valueAsNumber);
        }}
        className="accent-focus block h-11 w-full cursor-pointer"
      />
    </div>
  );
}

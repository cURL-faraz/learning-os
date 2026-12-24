"use client";

import { useEffect, useId, useState } from "react";
import type { SceneProps } from "@/content";
import { count, inDigits } from "@/words";
import { Spoken } from "../kit/spoken";
import type { SceneEvents } from "../registry";
import { Bars } from "./bars";
import { historyCost, mostCalls, rangeFrom } from "./history";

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
  const effect = !isShort
    ? "Tick this to see what it saves."
    : saved > 0
      ? `This saves ${inDigits(saved)} of ${count(full.total, "token")}.`
      : `Calls already add ${count(most, "token")} or less, so nothing changes.`;
  const range = rangeFrom(tokensPerCall);
  const effectId = useId();

  return (
    <section aria-label="What a growing history costs" className="space-y-5">
      <div>
        <dl className="grid gap-x-10 gap-y-2 sm:grid-cols-2">
          <Amount name="Every call sends the whole history" value={cost.total} isMain />
          <Amount name="Each part sent once" value={cost.once} />
        </dl>
        {/* Here and below, room for the longest words: nothing may move under the learner's finger. */}
        <p className="mt-2 min-h-[3.1em] sm:min-h-0">
          {calls === 1 ? "With one call there is nothing to send again." : `That is ${cost.total / cost.once} times as many, because old parts are sent again.`}
        </p>
        <Spoken
          text={`Every call sends the whole history: ${count(cost.total, "token")}. Each part sent once: ${count(cost.once, "token")}.${isShort ? ` ${effect}` : ""}`}
        />
      </div>
      <Bars
        sent={cost.sent}
        full={isKeptShort ? full.sent : undefined}
        canBeShort={shortTokensPerCall !== undefined}
        top={range.top}
      />
      <div className="space-y-3">
        {/* Side by side, the option below them still shows on a small laptop. */}
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          <Slider name="Number of calls" value={calls} words={inDigits(calls)} min={1} max={mostCalls} step={1} onChange={setCalls} />
          <Slider
            name="Tokens each call adds"
            value={added}
            words={inDigits(added)}
            spoken={isKeptShort ? `${inDigits(added)}, kept to ${inDigits(most)}` : undefined}
            min={range.fewest}
            max={range.most}
            step={range.step}
            onChange={setAdded}
          />
        </div>
        {shortTokensPerCall !== undefined && (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={isShort}
                aria-describedby={effectId}
                onChange={(event) => {
                  setIsShort(event.target.checked);
                }}
                className="accent-focus size-5 shrink-0"
              />
              <span>
                <span className="font-medium">Keep tool results short</span>
                <span className="text-muted text-sm">, at most {inDigits(shortTokensPerCall)} a call</span>
              </span>
            </label>
            <p id={effectId} className="text-muted min-h-[3.1em] pl-8 sm:min-h-0">
              {effect}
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
      <dd className={`text-2xl tracking-tight tabular-nums ${isMain ? "font-semibold" : ""}`}>{count(value, "token")}</dd>
    </div>
  );
}

interface SliderProps {
  name: string;
  value: number;
  words: string;
  /** For screen readers, when there is more to say than the words that show. */
  spoken?: string | undefined;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}

function Slider({ name, value, words, spoken = words, min, max, step, onChange }: SliderProps) {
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
        aria-valuetext={spoken}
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

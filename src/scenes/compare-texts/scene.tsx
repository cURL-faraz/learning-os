"use client";

import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import type { SceneProps } from "@/content";
import { count } from "@/words";
import { Control } from "../kit/control";
import { Spoken } from "../kit/spoken";
import type { SceneEvents } from "../registry";
import { cutText, type Cut } from "../tokenizer/cut";
import { isolate } from "../tokenizer/look";
import { CutBy, Tokens } from "../tokenizer/result";
import { TextArea } from "../tokenizer/text-field";
import { TokenizerStatus, useTokenizer } from "../tokenizer/use-tokenizer";
import { askFor, compareCounts } from "./compare";

/** Two or three texts, the number of tokens each takes, and the difference in words. The learner can put in their own. */
export function CompareTextsScene({ texts: given, onReady }: SceneProps["compare-texts"] & SceneEvents) {
  const startTexts = useMemo(() => given.map(({ text }) => text), [given]);
  const [texts, setTexts] = useState<readonly string[]>(startTexts);
  const [isOpen, setIsOpen] = useState(false);
  const { loading, retry } = useTokenizer(onReady);
  const section = useRef<HTMLElement>(null);
  // The fields answer each key at once; the counts follow as soon as they can.
  const textsToCut = useDeferredValue(texts);
  const tokenizer = loading.state === "ready" ? loading.tokenizer : undefined;
  const cuts = useMemo(() => tokenizer && textsToCut.map((text) => cutText(text, tokenizer)), [textsToCut, tokenizer]);

  // The count of only the start of a text says nothing about the whole.
  const tooLong = cuts?.filter(isCutShort).length ?? 0;
  const counts = cuts?.map(({ tokens }, i) => ({ label: isolate(given[i]?.label ?? ""), tokens: tokens.length })) ?? [];
  const sentences = tooLong > 0 ? [] : compareCounts(counts);
  const most = Math.max(...counts.map(({ tokens }) => tokens), 1);
  const ask = askFor(tooLong);
  // The sentences hold the counts already.
  const spoken = sentences.length > 0 ? sentences : [...(cuts?.map((cut, i) => `${counts[i]?.label ?? ""}: ${count(cut.tokens.length, "token")}, ${charactersOf(cut)}.`) ?? []), ask];

  return (
    <section ref={section} tabIndex={-1} aria-label="Compare texts" className="space-y-5 outline-none">
      {/* Room for the longer words of two texts, so that the fields stay in place. */}
      <div className="min-h-20 sm:min-h-14">
        {cuts ? (
          <>
            {sentences.length > 0 ? (
              sentences.map((sentence) => (
                <p key={sentence} className="text-xl font-semibold tracking-tight wrap-anywhere">
                  {sentence}
                </p>
              ))
            ) : (
              <p className="text-xl">{ask}</p>
            )}
            <CutBy />
            <Spoken text={spoken.join(" ")} />
          </>
        ) : (
          <TokenizerStatus
            state={loading.state}
            onRetry={() => {
              retry();
              // The button goes away, and focus must not go with it.
              section.current?.focus();
            }}
          />
        )}
      </div>
      <ul className="space-y-4">
        {given.map(({ label }, i) => (
          <li key={label}>
            <ComparedText
              label={label}
              text={texts[i] ?? ""}
              cut={cuts?.[i]}
              share={tooLong > 0 ? 0 : (counts[i]?.tokens ?? 0) / most}
              onChange={(text) => {
                setTexts(texts.with(i, text));
              }}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Control
          isOff={texts.every((text, i) => text === startTexts[i])}
          onPress={() => {
            setTexts(startTexts);
          }}
        >
          Back to the start texts
        </Control>
        {cuts && (
          <Control
            isExpanded={isOpen}
            onPress={() => {
              setIsOpen(!isOpen);
            }}
          >
            See the tokens
          </Control>
        )}
      </div>
      {isOpen && cuts?.map((cut, i) => cut.text !== "" && <TokensOf key={i} label={given[i]?.label ?? ""} cut={cut} hasHint={cuts.findIndex(({ text }) => text !== "") === i} />)}
    </section>
  );
}

const isCutShort = ({ shown, text }: Cut) => shown.length < text.length;
const charactersOf = (cut: Cut) => `${isCutShort(cut) ? "only the first " : ""}${count(cut.characters, "character")}`;

interface ComparedTextProps {
  label: string;
  text: string;
  /** Missing while the tokenizer loads. */
  cut: Cut | undefined;
  /** Its part of the most tokens that a text here takes. */
  share: number;
  onChange: (text: string) => void;
}

function ComparedText({ label, text, cut, share, onChange }: ComparedTextProps) {
  const id = useId();
  return (
    <>
      <div className="flex min-h-8 flex-wrap items-baseline justify-between gap-x-4">
        <label htmlFor={id} dir="auto" className="min-w-0 font-medium wrap-anywhere">
          {label}
        </label>
        <p id={`${id}-count`}>
          {cut && (
            <>
              <strong className="text-lg font-semibold">{count(cut.tokens.length, "token")}</strong>
              <span className="text-muted text-sm">, {charactersOf(cut)}</span>
            </>
          )}
        </p>
      </div>
      <div aria-hidden="true" className="bg-line mt-1 h-2 overflow-hidden rounded-full">
        <div className="bg-focus h-full rounded-full transition-[width] duration-300 ease-out" style={{ width: `${share * 100}%` }} />
      </div>
      <TextArea id={id} text={text} onChange={onChange} describedBy={`${id}-count`} />
    </>
  );
}

function TokensOf({ label, cut, hasHint }: { label: string; cut: Cut; hasHint: boolean }) {
  const [picked, setPicked] = useState<{ text: string; index: number }>();
  return (
    <div className="space-y-2">
      <p dir="auto" className="font-medium wrap-anywhere">{label}</p>
      <Tokens
        cut={cut}
        name={`Tokens of ${isolate(label)}`}
        hasHint={hasHint}
        // A token that was picked in another text means nothing in this one.
        selected={picked?.text === cut.text ? picked.index : undefined}
        onSelect={(index) => {
          setPicked({ text: cut.text, index });
        }}
      />
    </div>
  );
}

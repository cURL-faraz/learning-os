import { useId, useRef, useState } from "react";
import type { TokenizerGuess } from "@/content";
import { count } from "@/words";
import { Control } from "../kit/control";
import { Tick } from "./goal-note";
import { lookOf, nameOf } from "./look";
import { Spoken } from "../kit/spoken";
import type { Tokenizer } from "./tokenizer";
import { MarkedText } from "./visible-text";

/** The digits of what was typed, of any keyboard: ۱۲ is 12. */
export function readGuess(typed: string): string {
  const digits = typed.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 0xf)).replace(/\D/g, "");
  return digits.replace(/^0+(?=\d)/, "").slice(0, 4);
}

interface Props {
  guesses: readonly TokenizerGuess[];
  /** Missing while it loads. The learner can guess without it. */
  tokenizer: Tokenizer | undefined;
  isChecked: boolean;
  onCheck: () => void;
}

/** The learner guesses how many tokens each text is, then sees the real counts beside the guesses. Nothing is graded or saved. */
export function Guesses({ guesses, tokenizer, isChecked, onCheck }: Props) {
  const [numbers, setNumbers] = useState<readonly string[]>(() => guesses.map(() => ""));
  const [isAsking, setIsAsking] = useState(false);
  const fields = useRef<(HTMLInputElement | null)[]>([]);
  const id = useId();
  const real = isChecked && tokenizer ? guesses.map(({ text }) => tokenizer.cut(text).reduce((sum, { tokens }) => sum + tokens.length, 0)) : undefined;
  const summary = real?.map((tokens, i) => `${guesses[i]?.label ?? ""}: you guessed ${numbers[i] ?? ""}, it is ${count(tokens, "token")}.`).join(" ");

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const empty = numbers.indexOf("");
        setIsAsking(empty !== -1);
        if (empty === -1) onCheck();
        else fields.current[empty]?.focus();
      }}
    >
      <ul className="space-y-3">
        {guesses.map(({ label, text, explanation }, i) => {
          const tokens = real?.[i];
          return (
            <li key={i} className="bg-surface border-line rounded-lg border px-4 py-3">
              <p dir="auto" className="text-muted text-sm">{label}</p>
              <MarkedText text={text} className="block text-xl font-medium" />
              <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-1">
                <label className="flex items-center gap-3">
                  <span className="sr-only">
                    {label}, {nameOf(lookOf([new TextEncoder().encode(text)])[0] ?? [])}.
                  </span>
                  Your guess
                  <input
                    ref={(field) => {
                      fields.current[i] = field;
                    }}
                    value={numbers[i]}
                    readOnly={isChecked}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-describedby={tokens === undefined ? undefined : `${id}-${i}`}
                    onChange={(event) => {
                      setNumbers(numbers.with(i, readGuess(event.target.value)));
                    }}
                    className="border-edge bg-paper read-only:border-line min-h-11 w-20 rounded-lg border px-3 text-center text-lg"
                  />
                </label>
                {tokens !== undefined && (
                  <p id={`${id}-${i}`} className="flex items-center gap-2">
                    Real count{" "}
                    <strong className="text-lg font-semibold">{count(tokens, "token")}</strong>
                    {Number(numbers[i]) === tokens && (
                      <span className="text-result flex items-center gap-1.5 font-medium">
                        <Tick /> Same
                      </span>
                    )}
                  </p>
                )}
              </div>
              {tokens !== undefined && explanation && <p dir="auto" className="mt-2">{explanation}</p>}
            </li>
          );
        })}
      </ul>
      <Control isOff={isChecked}>Check</Control>
      <p role="status" className={isAsking ? "" : "sr-only"}>
        {isAsking && "Write a number beside every text first. A rough guess is fine."}
      </p>
      <Spoken text={summary ?? ""} />
    </form>
  );
}

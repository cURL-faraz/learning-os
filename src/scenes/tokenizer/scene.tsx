"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { SceneProps } from "@/content";
import type { SceneEvents } from "../registry";
import { Control } from "./control";
import { cutText, type Cut } from "./cut";
import { GoalNote } from "./goal-note";
import { Guesses } from "./guesses";
import { loadTokenizer } from "./load";
import { Merges, Tokens, Total } from "./result";
import { TextField } from "./text-field";
import type { Tokenizer } from "./tokenizer";

type Loading = { state: "loading" } | { state: "failed" } | { state: "ready"; tokenizer: Tokenizer };

/**
 * The learner changes a text and sees at once how `o200k_base` cuts it into tokens. A lesson can give them a goal,
 * open on the merges, or ask for guesses first.
 */
export function TokenizerScene({ text: startText, goal, view, guesses, onReady }: SceneProps["tokenizer"] & SceneEvents) {
  const [text, setText] = useState(startText);
  const [loading, setLoading] = useState<Loading>({ state: "loading" });
  const [picked, setPicked] = useState<{ cut: Cut; index: number }>();
  /** The part that is folded at first: the merges or, when those come first, the tokens. */
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isChecked, setIsChecked] = useState(false);
  const [isTrying, setIsTrying] = useState(false);
  const section = useRef<HTMLElement>(null);
  // The field answers each key at once; the tokens follow as soon as they can.
  const textToCut = useDeferredValue(text);

  useEffect(() => {
    if (loading.state !== "loading") return;
    let isGone = false;
    const show = (next: Loading) => {
      if (!isGone) setLoading(next);
    };
    loadTokenizer().then(
      (tokenizer) => {
        show({ state: "ready", tokenizer });
      },
      () => {
        show({ state: "failed" });
      },
    );
    return () => {
      isGone = true;
    };
  }, [loading.state]);

  const isReady = loading.state !== "loading";
  useEffect(() => {
    if (isReady) onReady?.();
  }, [isReady, onReady]);

  const tokenizer = loading.state === "ready" ? loading.tokenizer : undefined;
  const cut = useMemo(() => tokenizer && cutText(textToCut, tokenizer), [textToCut, tokenizer]);
  // A token that was picked in another text means nothing in this one.
  const selected = picked && picked.cut === cut ? picked.index : undefined;
  const select = useCallback(
    (index: number) => {
      if (cut) setPicked({ cut, index });
    },
    [cut],
  );

  const status = (
    <>
      {/* The learner can guess in the meantime, and needs no tokenizer for that. */}
      {loading.state === "loading" && (!guesses || isChecked) && (
        <p role="status" className="text-muted">
          Getting the tokenizer. It is about 1 MB, so this can take a moment.
        </p>
      )}
      {loading.state === "failed" && (
        <div role="alert" className="space-y-3">
          <p>The tokenizer did not load. Check your connection, then try again.</p>
          <Control
            onPress={() => {
              setLoading({ state: "loading" });
              // This button goes away, and focus must not go with it.
              section.current?.focus();
            }}
          >
            Try again
          </Control>
        </div>
      )}
    </>
  );
  const field = (
    <TextField text={text} startText={startText} shownText={textToCut} onChange={setText}>
      {goal && cut && <GoalNote goal={goal} startText={startText} text={cut.text} tokenCount={cut.tokens.length} />}
    </TextField>
  );
  const more = (name: string) => (
    <Control
      isExpanded={isMoreOpen}
      onPress={() => {
        setIsMoreOpen(!isMoreOpen);
      }}
    >
      {name}
    </Control>
  );
  const merges = (isMain: boolean) => cut && tokenizer && <Merges cut={cut} selected={selected} tokenizer={tokenizer} isMain={isMain} />;
  const tokens = cut && <Tokens cut={cut} selected={selected} onSelect={select} />;

  const mergesFirst = (
    <>
      {status}
      {merges(true)}
      {/* It would jump down when the merges come. */}
      {isReady && field}
      {cut && (
        <>
          <Total cut={cut} />
          {more("See all tokens")}
          {isMoreOpen && tokens}
        </>
      )}
    </>
  );
  const tokensFirst = (
    <>
      {field}
      {status}
      {cut && (
        <>
          <Total cut={cut} />
          {tokens}
          {cut.pieces.length > 0 && (
            <div className="space-y-4">
              {more("See how it was cut")}
              {isMoreOpen && merges(false)}
            </div>
          )}
        </>
      )}
    </>
  );
  const guessesFirst = guesses && (
    <>
      <Guesses
        guesses={guesses}
        tokenizer={tokenizer}
        isChecked={isChecked}
        onCheck={() => {
          setIsChecked(true);
        }}
      />
      {!isTrying && status}
      {isChecked && tokenizer && (
        <Control
          isExpanded={isTrying}
          onPress={() => {
            setIsTrying(!isTrying);
          }}
        >
          Try a text of your own
        </Control>
      )}
      {isTrying && tokensFirst}
    </>
  );

  return (
    <section ref={section} tabIndex={-1} aria-label="Tokenizer" className="space-y-5 outline-none">
      {guessesFirst ?? (view === "merges" ? mergesFirst : tokensFirst)}
    </section>
  );
}

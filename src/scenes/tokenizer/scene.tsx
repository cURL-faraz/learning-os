"use client";

import { useDeferredValue, useEffect, useId, useRef, useState } from "react";
import type { SceneProps } from "@/content";
import { Control } from "./control";
import { loadTokenizer } from "./load";
import type { SceneEvents } from "../registry";
import { Result } from "./result";
import type { Tokenizer } from "./tokenizer";

type Loading = { state: "loading" } | { state: "failed" } | { state: "ready"; tokenizer: Tokenizer };

/** The learner changes a text and sees at once how `o200k_base` cuts it into tokens. */
export function TokenizerScene({ text: startText, onReady }: SceneProps["tokenizer"] & SceneEvents) {
  const [text, setText] = useState(startText);
  const [loading, setLoading] = useState<Loading>({ state: "loading" });
  const fieldId = useId();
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

  return (
    <section ref={section} tabIndex={-1} aria-label="Tokenizer" className="space-y-5 outline-none">
      <div>
        <label htmlFor={fieldId} className="font-medium">
          Change this text
        </label>
        <textarea
          id={fieldId}
          value={text}
          dir="auto"
          rows={2}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onChange={(event) => {
            setText(event.target.value);
          }}
          className="bg-surface border-edge mt-1.5 mb-2 block field-sizing-content max-h-40 min-h-12 w-full resize-none rounded-lg border px-3.5 py-2.5 text-lg"
        />
        <Control
          isOff={text === startText}
          onPress={() => {
            setText(startText);
          }}
        >
          Back to the start text
        </Control>
      </div>
      {loading.state === "loading" && (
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
      {loading.state === "ready" && <Result text={textToCut} tokenizer={loading.tokenizer} />}
    </section>
  );
}

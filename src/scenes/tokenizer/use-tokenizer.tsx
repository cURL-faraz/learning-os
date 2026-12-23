import { useCallback, useEffect, useState } from "react";
import type { SceneEvents } from "../registry";
import { Control } from "../kit/control";
import { loadTokenizer } from "./load";
import type { Tokenizer } from "./tokenizer";

export type Loading = { state: "loading" } | { state: "failed" } | { state: "ready"; tokenizer: Tokenizer };

/** Loads the tokenizer when a scene shows. `onReady` hears when it is there, or that it could not be loaded. */
export function useTokenizer(onReady: SceneEvents["onReady"]): { loading: Loading; retry: () => void } {
  const [loading, setLoading] = useState<Loading>({ state: "loading" });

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

  const retry = useCallback(() => {
    setLoading({ state: "loading" });
  }, []);
  return { loading, retry };
}

interface Props {
  state: Loading["state"];
  /** The scene has something to do without the tokenizer, so there is no need to speak of waiting. */
  isQuiet?: boolean;
  onRetry: () => void;
}

/** Says that the tokenizer is on its way, or that it did not come. */
export function TokenizerStatus({ state, isQuiet = false, onRetry }: Props) {
  if (state === "loading" && !isQuiet) {
    return (
      <p role="status" className="text-muted">
        Getting the tokenizer. It is about 1 MB, so this can take a moment.
      </p>
    );
  }
  if (state !== "failed") return null;
  return (
    <div role="alert" className="space-y-3">
      <p>The tokenizer did not load. Check your connection, then try again.</p>
      <Control onPress={onRetry}>Try again</Control>
    </div>
  );
}

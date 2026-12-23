import type { Tokenizer } from "./tokenizer";

let loading: Promise<Tokenizer> | undefined;

/** Gets the tokenizer once, from the app's own files. After a failure, the next call tries again. */
export function loadTokenizer(): Promise<Tokenizer> {
  loading ??= import("./ranks").then(
    ({ tokenizer }) => tokenizer,
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

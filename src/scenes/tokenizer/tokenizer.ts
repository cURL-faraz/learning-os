/** Some bytes of the text that belong together, and the id that `o200k_base` gives them. */
export interface Part {
  bytes: Uint8Array;
  id: number;
}

/** The tokenizer first splits text into pieces, much like words, and never joins across two of them. */
export interface Piece {
  text: string;
  tokens: Part[];
}

/** How a piece looks after some merges. */
export interface MergeStep {
  parts: Part[];
  /** The part that this step made, by its place in `parts`. Nothing at the start. */
  joined: number | undefined;
}

export interface Tokenizer {
  /** Names of special tokens, such as `<|endoftext|>`, are cut like any other text. */
  cut: (text: string) => Piece[];
  /** Every merge of one piece, from single bytes to its tokens. */
  steps: (piece: string) => MergeStep[];
}

const encoder = new TextEncoder();
/** Bytes as a string with one character for each, to look them up by. */
const keyOf = (bytes: Iterable<number>) => String.fromCharCode(...bytes);

/** `vocabulary` holds the text or the bytes of every token, at the place of its id. */
export function createTokenizer(vocabulary: readonly (string | number[])[], pieces: RegExp): Tokenizer {
  const ids = new Map<string, number>();
  vocabulary.forEach((token, id) => {
    const isAscii = typeof token === "string" && /^[\0-\x7f]*$/.test(token);
    ids.set(isAscii ? token : keyOf(typeof token === "string" ? encoder.encode(token) : token), id);
  });

  function part(bytes: Uint8Array): Part {
    const id = ids.get(keyOf(bytes));
    if (id === undefined) throw new Error("o200k_base has no token for these bytes.");
    return { bytes, id };
  }

  /** Joins the pair with the lowest id, again and again, and reports each place where it did. */
  function merge(piece: string, onJoin: (index: number) => void) {
    const key = keyOf(encoder.encode(piece));
    const starts = Array.from(key, (_, i) => i);
    const pairId = (i: number) => (i + 1 < starts.length ? (ids.get(key.slice(starts[i], starts[i + 2])) ?? Infinity) : Infinity);
    const pairs = starts.map((_, i) => pairId(i));
    for (;;) {
      let lowest = 0;
      for (let i = 1; i < pairs.length; i++) if ((pairs[i] ?? Infinity) < (pairs[lowest] ?? Infinity)) lowest = i;
      if ((pairs[lowest] ?? Infinity) === Infinity) return;
      starts.splice(lowest + 1, 1);
      pairs.splice(lowest + 1, 1);
      pairs[lowest] = pairId(lowest);
      if (lowest > 0) pairs[lowest - 1] = pairId(lowest - 1);
      onJoin(lowest);
    }
  }

  function join(parts: readonly Part[], index: number): Part[] {
    const pair = parts.slice(index, index + 2);
    return parts.toSpliced(index, 2, part(Uint8Array.from(pair.flatMap(({ bytes }) => [...bytes]))));
  }

  const single = (piece: string) => Array.from(encoder.encode(piece), (byte) => part(Uint8Array.of(byte)));

  return {
    cut: (text) =>
      Array.from(text.toWellFormed().matchAll(pieces), ([piece]) => {
        const lengths = Array.from(encoder.encode(piece), () => 1);
        merge(piece, (index) => {
          lengths.splice(index, 2, (lengths[index] ?? 0) + (lengths[index + 1] ?? 0));
        });
        const bytes = encoder.encode(piece);
        let start = 0;
        const tokens = lengths.map((length) => part(bytes.subarray(start, (start += length))));
        return { text: piece, tokens };
      }),
    steps: (piece) => {
      const steps: MergeStep[] = [{ parts: single(piece), joined: undefined }];
      merge(piece, (index) => {
        steps.push({ parts: join(steps.at(-1)?.parts ?? [], index), joined: index });
      });
      return steps;
    },
  };
}

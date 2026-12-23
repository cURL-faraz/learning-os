import ranks from "gpt-tokenizer/bpeRanks/o200k_base";
import { O200KBase } from "gpt-tokenizer/encodingParams/o200k_base";
import { createTokenizer } from "./tokenizer";

// About 1 MB over the network. Only `loadTokenizer` may import this file, and only on demand.
export const tokenizer = createTokenizer(ranks, O200KBase(ranks).tokenSplitRegex);

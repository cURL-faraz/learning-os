/** How far the sliders go, and in which steps. A lesson can start them anywhere in between. */
export const limits = { calls: 20, fewestTokens: 100, mostTokens: 5000, tokenStep: 100 } as const;

export interface HistoryCost {
  /** Input tokens of each call: all that was added so far. */
  sent: number[];
  /** Input tokens of all calls together. */
  total: number;
  /** What it would be if each part were sent only once. */
  once: number;
}

/** What `calls` calls send when each adds `added` tokens to the history and sends all of it. */
export function historyCost(calls: number, added: number): HistoryCost {
  const sent = Array.from({ length: calls }, (_, i) => (i + 1) * added);
  return { sent, total: sent.reduce((sum, tokens) => sum + tokens, 0), once: calls * added };
}

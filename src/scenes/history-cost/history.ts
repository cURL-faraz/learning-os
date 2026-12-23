export const mostCalls = 20;

/** The slider for the tokens that each call adds, and the top of the chart, for a lesson that starts it at `tokensPerCall`. */
export function rangeFrom(tokensPerCall: number) {
  const most = 2 * tokensPerCall;
  // The largest bar there can be. One scale for all, so that a bar grows with every step and equal numbers look equal.
  return { fewest: 100, most, step: 100, top: mostCalls * most };
}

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

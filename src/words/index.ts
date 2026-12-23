/** `1 step`, `2 steps`. */
export const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;

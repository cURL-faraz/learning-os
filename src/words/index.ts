const digits = new Intl.NumberFormat("en-GB");

/** `55,000`. */
export const inDigits = (amount: number) => digits.format(amount);

/** `1 step`, `2 steps`, `1,000 steps`. */
export const count = (amount: number, word: string) => `${inDigits(amount)} ${word}${amount === 1 ? "" : "s"}`;

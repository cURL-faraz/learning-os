const digits = new Intl.NumberFormat("en-GB");

/** `55,000`. */
export const inDigits = (amount: number) => digits.format(amount);

/** `55,000 tokens`. */
export const tokens = (amount: number) => `${inDigits(amount)} ${amount === 1 ? "token" : "tokens"}`;

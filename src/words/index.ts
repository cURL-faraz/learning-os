/** `1 step`, `2 steps`. */
export const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;

/** Leaves out the kind of which there is none. */
export const amounts = (exercises: number, questions: number) => [
  ...(exercises ? [count(exercises, "exercise")] : []),
  ...(questions ? [count(questions, "question")] : []),
];

/** `a`, `a and b`, `a, b and c`. */
export const listOf = (items: readonly string[]) => items.join(", ").replace(/, ([^,]*)$/, " and $1");

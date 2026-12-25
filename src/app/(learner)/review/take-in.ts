import type { ReviewLesson } from "./review-list";

/**
 * The list to show when newer data comes while Review is open. What is solved goes, and what is new comes
 * at the end. A question stays in its portion, and one in use, so with an answer being written or its
 * feedback, stays as it is.
 */
export function takeIn(shown: readonly ReviewLesson[], fresh: readonly ReviewLesson[], isInUse: (questionId: string) => boolean): ReviewLesson[] {
  return merge(shown, fresh, (old, now): ReviewLesson | undefined => {
    const questions = merge(old.questions, now?.questions ?? [], (question, newer) => (isInUse(question.id) ? question : newer && { ...newer, portion: question.portion }));
    const exercises = now?.exercises ?? [];
    return questions.length || exercises.length ? { ...(now ?? old), questions, exercises } : undefined;
  });
}

/** Keeps the order that is shown, so that nothing jumps. */
function merge<T extends { id: string }>(shown: readonly T[], fresh: readonly T[], update: (old: T, now: T | undefined) => T | undefined): T[] {
  const known = new Set(shown.map(({ id }) => id));
  return [
    ...shown.flatMap((old) => update(old, fresh.find(({ id }) => id === old.id)) ?? []),
    ...fresh.filter(({ id }) => !known.has(id)),
  ];
}

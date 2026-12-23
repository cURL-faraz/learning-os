// The learner's code on this device, so it survives a reload. Storage may be full, blocked or
// missing; then the code simply lives as long as the page.

interface Exercise {
  id: string;
  starter: string;
}

/** A new starter gets a new key, so an old draft never lands in a changed exercise. */
const keyOf = ({ id, starter }: Exercise) => `exercise-draft:${id}:${hash(starter)}`;

function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return (value >>> 0).toString(36);
}

export function readDraft(exercise: Exercise): string {
  try {
    return localStorage.getItem(keyOf(exercise)) ?? exercise.starter;
  } catch {
    return exercise.starter;
  }
}

export function saveDraft(exercise: Exercise, code: string) {
  try {
    if (code === exercise.starter) localStorage.removeItem(keyOf(exercise));
    else localStorage.setItem(keyOf(exercise), code);
  } catch {
    // Nothing to do: the editor still has the code.
  }
}

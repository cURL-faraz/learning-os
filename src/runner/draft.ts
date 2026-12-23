// The learner's code on this device, so it survives a reload. Storage may be full, blocked or
// missing; then the code simply lives as long as the page.

import { z } from "zod/mini";

interface Exercise {
  id: string;
  starter: string;
}

/** Far more than an exercise needs, so one paste cannot fill the storage. */
const DRAFT_LIMIT = 100_000;

const draftSchema = z.object({ starter: z.string(), code: z.string() });

const keyOf = ({ id }: Exercise) => `exercise-draft:${id}`;

interface Draft {
  /** What the editor should show. */
  code: string;
  /** The learner's code from before the starter changed. It stays stored until they write again. */
  earlier: string | null;
}

export function readDraft(exercise: Exercise): Draft {
  const { starter } = exercise;
  try {
    const { data } = draftSchema.safeParse(JSON.parse(localStorage.getItem(keyOf(exercise)) ?? "null"));
    if (data?.starter === starter) return { code: data.code, earlier: null };
    return { code: starter, earlier: data && data.code !== starter ? data.code : null };
  } catch {
    return { code: starter, earlier: null };
  }
}

const hintsKeyOf = ({ id }: Exercise) => `exercise-hints:${id}`;

/** How many hints the learner has opened. Kept apart from the code, which a reset or a new starter replaces. */
export function readHints(exercise: Exercise): number {
  try {
    return z.int().check(z.gte(0)).safeParse(Number(localStorage.getItem(hintsKeyOf(exercise)))).data ?? 0;
  } catch {
    return 0;
  }
}

export function saveHints(exercise: Exercise, opened: number) {
  try {
    localStorage.setItem(hintsKeyOf(exercise), String(opened));
  } catch {
    // Then they are open for as long as the page lives.
  }
}

/** Says whether the code will survive a reload. */
export function saveDraft(exercise: Exercise, code: string): boolean {
  const { starter } = exercise;
  if (code.length > DRAFT_LIMIT) return false;
  try {
    if (code === starter) localStorage.removeItem(keyOf(exercise));
    else localStorage.setItem(keyOf(exercise), JSON.stringify({ starter, code }));
    return true;
  } catch {
    return false;
  }
}

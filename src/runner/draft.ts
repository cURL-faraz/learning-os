// The learner's code on this device, so it survives a reload. Storage may be full, blocked or
// missing; then the code simply lives as long as the page.

import { z } from "zod/mini";

interface Exercise {
  id: string;
  starter: string;
}

/** Far more than an exercise needs, so one paste cannot fill the storage. */
const DRAFT_LIMIT = 100_000;

const replacedSchema = z.object({ code: z.string(), by: z.enum(["reset", "attempt", "new starter"]) });
const draftSchema = z.object({ starter: z.string(), code: z.string(), replaced: z.optional(replacedSchema) });

/** The learner's code that something else took the place of. It is kept until they write again. */
export type Replaced = z.infer<typeof replacedSchema>;

const keyOf = ({ id }: Exercise) => `exercise-draft:${id}`;

interface Draft {
  /** What the editor should show. */
  code: string;
  replaced: Replaced | null;
}

export function readDraft(exercise: Exercise): Draft {
  const { starter } = exercise;
  try {
    const { data } = draftSchema.safeParse(JSON.parse(localStorage.getItem(keyOf(exercise)) ?? "null"));
    if (data?.starter === starter) return { code: data.code, replaced: data.replaced ?? null };
    const theirs = data?.replaced?.code ?? data?.code ?? starter;
    return { code: starter, replaced: theirs === starter ? null : { code: theirs, by: "new starter" } };
  } catch {
    return { code: starter, replaced: null };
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

/** Says whether the code, and what it replaced, will survive a reload. */
export function saveDraft(exercise: Exercise, code: string, replaced: Replaced | null = null): boolean {
  const { starter } = exercise;
  if (code.length > DRAFT_LIMIT) return false;
  try {
    const canKeep = replaced === null || replaced.code.length <= DRAFT_LIMIT;
    const kept = canKeep && replaced ? { replaced } : {};
    if (code === starter && !kept.replaced) localStorage.removeItem(keyOf(exercise));
    else localStorage.setItem(keyOf(exercise), JSON.stringify({ starter, code, ...kept }));
    return canKeep;
  } catch {
    return false;
  }
}

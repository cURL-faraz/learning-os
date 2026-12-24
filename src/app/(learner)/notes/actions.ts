"use server";

import { z } from "zod";
import { requireLearner } from "@/auth";
import { getOwnNotes, saveOwnNotes as save, type OwnNotes } from "@/notes";
import { syncSoon } from "@/sync";
import { longestNotes } from "./limits";

// Each action checks who asks first. The lesson may have left the vault: its notes can still be written.

const lessonId = z.string().max(300).regex(/^[a-z\d]+(-[a-z\d]+)*$/);
const notesSchema = z.object({ lessonId, text: z.string().max(longestNotes), version: z.int().min(0) });

/** Saves the learner's own notes, unless another tab or device saved some since. Then it gives those. */
export async function saveOwnNotes(notes: z.input<typeof notesSchema>): Promise<{ isSaved: boolean; latest: OwnNotes }> {
  const learner = await requireLearner();
  syncSoon(learner.id);
  const { lessonId, ...written } = notesSchema.parse(notes);
  return save(learner.id, lessonId, written);
}

const readSchema = z.object({ lessonId });

export async function readOwnNotes(asked: z.input<typeof readSchema>): Promise<OwnNotes> {
  const learner = await requireLearner();
  return getOwnNotes(learner.id, readSchema.parse(asked).lessonId);
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { getLesson } from "@/content";
import { recordStep } from "@/progress";

const placeSchema = z.object({
  lessonId: z.string().max(300),
  /** The step as the open page shows it. The lesson may have been edited since. */
  step: z.object({ index: z.int().min(0), title: z.string().max(2000), isSeen: z.boolean() }),
  /** The first save after a lesson was opened. */
  isOpening: z.boolean(),
});

/** Remembers where the learner is in a lesson. */
export async function savePlace(place: z.input<typeof placeSchema>): Promise<void> {
  const { id } = await requireLearner();
  const { lessonId, step, isOpening } = placeSchema.parse(place);
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new Error("There is no such lesson.");
  await recordStep(id, lesson, step);
  // Makes the browser drop the screens it keeps for its Back button. Once is enough: none of them can
  // come back while the lesson is open, so the later steps need not render anything again.
  if (isOpening) revalidatePath("/", "layout");
}

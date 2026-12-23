"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { getLesson } from "@/content";
import { recordStep } from "@/progress";

const placeSchema = z.object({ lessonId: z.string(), step: z.int().min(0) });

/** Remembers where the learner is in a lesson. */
export async function savePlace(place: z.input<typeof placeSchema>): Promise<void> {
  const { id } = await requireLearner();
  const { lessonId, step } = placeSchema.parse(place);
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new Error("There is no such lesson.");
  await recordStep(id, lesson, step);
  // Today and Roadmap show it, also when the learner goes back to them with the browser's button.
  revalidatePath("/", "layout");
}

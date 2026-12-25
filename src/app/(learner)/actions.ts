"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { chooseDepth, chooseTime, timeChoices } from "@/progress";
import { getToday } from "./today";

const timeSchema = z.coerce.number().pipe(z.literal(timeChoices));
const depthSchema = z.enum(["job-ready", "deep"]);

/** From the buttons that say how much time there is. */
export async function pickTime(form: FormData): Promise<void> {
  const { id } = await requireLearner();
  await chooseTime(id, await getToday(), timeSchema.parse(form.get("minutes")));
  revalidatePath("/", "layout");
}

/** From the Job-ready and Deep buttons. */
export async function pickDepth(form: FormData): Promise<void> {
  const { id } = await requireLearner();
  await chooseDepth(id, depthSchema.parse(form.get("depth")));
  // Today plans from the same depth.
  revalidatePath("/", "layout");
}

/** Sends the screen that asks as it is now, and drops the copies that the browser keeps of the others. */
export async function readAgain(): Promise<void> {
  await requireLearner();
  revalidatePath("/", "layout");
}

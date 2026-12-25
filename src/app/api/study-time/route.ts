import { z } from "zod";
import { withLearner } from "@/auth";
import { countMinute, studyKinds } from "@/studytime";
import { getTimeZone } from "../../(learner)/today";

const messageSchema = z.strictObject({ id: z.uuid(), kind: z.enum(studyKinds) });

/**
 * An open page says that a minute of study is full. Not a server action: those wait for each other, so
 * one could hold up an answer, and one without a login would take the learner off the page.
 */
export const POST = withLearner(async (request, { learner }) => {
  const message = messageSchema.safeParse(await request.json().catch(() => null));
  if (!message.success) return new Response(null, { status: 400 });
  await countMinute(learner.id, message.data, await getTimeZone());
  return new Response(null, { status: 204 });
});

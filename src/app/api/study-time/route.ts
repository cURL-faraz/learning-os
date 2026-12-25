import { z } from "zod";
import { withLearner } from "@/auth";
import { getEnv } from "@/env";
import { countMinute, studyKinds } from "@/studytime";
import { getTimeZone } from "../../(learner)/today";

const messageSchema = z.strictObject({ id: z.uuid(), kind: z.enum(studyKinds) });

const LONGEST = 1024;

/**
 * An open page says that a minute of study is full. Not a server action: those wait for each other, so
 * one could hold up an answer, and one without a login would take the learner off the page. So it also
 * checks itself what Next checks for an action: that the message comes from a page of this app.
 */
export const POST = withLearner(async (request, { learner }) => {
  if (request.headers.get("origin") !== new URL(getEnv().BETTER_AUTH_URL).origin) return new Response(null, { status: 403 });
  const body = await readShort(request);
  if (body === null) return new Response(null, { status: 413 });
  const message = messageSchema.safeParse(body);
  if (!message.success) return new Response(null, { status: 400 });
  await countMinute(learner.id, message.data, await getTimeZone());
  return new Response(null, { status: 204 });
});

/** The JSON in the body, undefined when it is none, or null when it is too long. Stops reading there. */
async function readShort(request: Request): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of request.body ?? []) {
    length += chunk.byteLength;
    if (length > LONGEST) return null;
    chunks.push(chunk);
  }
  try {
    // JSON's own null is no message either, but not too long.
    return (JSON.parse(Buffer.concat(chunks).toString()) as unknown) ?? undefined;
  } catch {
    return undefined;
  }
}

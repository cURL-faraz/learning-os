import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { readForeignMarkdown } from "@/content";
import { getDb, parkedQuestion } from "@/db";

/** An answer from the provider, ready to show. */
export interface Answer {
  /** Safe HTML without links. */
  html: string;
  /** As it was sent. It is data from outside: only `rewriteMarkdown` may put it in a file. */
  markdown: string;
  sources: { title: string; url: string | null }[];
}

export type Taken = { ok: true } | { ok: false; reason: string };

/** Control characters and signs that cannot be seen, but for those that Persian and Arabic need. */
const invisible = /(?![\n\t\u061c\u200c-\u200f])[\p{Cc}\p{Cf}]/u;
/** Stops at a text that is too long: nothing else may read it. */
const line = (longest: number) => z.string().max(longest, { abort: true }).refine((text) => !invisible.test(text), "has invisible characters");

/** The address of a source that is a link, or null when it is a title. */
function httpsUrl(source: string): string | null {
  const url = /^https:\/\/\S+$/i.test(source) ? URL.parse(source) : null;
  return url && !url.username && !url.password ? url.href : null;
}

const source = line(500)
  .refine((text) => text.trim() !== "", "is empty")
  .refine((text) => httpsUrl(text) !== null || !/[a-z][a-z\d+.-]*:\/\/|^\s*(?:javascript|data|mailto):/i.test(text), "must be a title or one https link")
  .refine((text) => !/[\n<>]/.test(text), "must be one line without HTML");

/** The file `questions/*.yaml` of the exchange, as its SCHEMA.md describes it. */
const answerSchema = z.strictObject({
  version: z.literal(1),
  ref: z.string().regex(/^[a-z\d]{2,16}$/),
  lesson: z.string().max(300),
  question: z.string().max(5000),
  answer: line(4000)
    .refine((text) => text.trim() !== "", "is empty")
    .superRefine((text, context) => {
      const { words, hasLink, hasHtml } = readForeignMarkdown(text);
      // A little over the 200 of the format: not every program counts words the same way.
      if (words > 250) context.addIssue({ code: "custom", message: "is longer than 200 words" });
      if (hasLink) context.addIssue({ code: "custom", message: "has a link" });
      if (hasHtml) context.addIssue({ code: "custom", message: "has HTML" });
    }),
  sources: z.array(source).max(10).nullish(),
});

/**
 * Takes in an answer from outside for one of the learner's questions. All of it is data: it is checked,
 * saved as text and shown as text. Taking the same one in again changes nothing, and a corrected one
 * takes the place of the first. It never touches what the learner wrote.
 */
export async function takeAnswer(learnerId: string, file: unknown): Promise<Taken> {
  const parsed = answerSchema.safeParse(file);
  if (!parsed.success) {
    // Names what is wrong, and never repeats what was in the file.
    const reasons = parsed.error.issues.map(({ path, message, code }) =>
      code === "unrecognized_keys" ? "The file has a field that is not known" : `${path.join(".") || "The file"}: ${message}`,
    );
    return { ok: false, reason: reasons.slice(0, 5).join(". ") };
  }
  const { ref, lesson, answer, sources } = parsed.data;
  const db = await getDb();
  // The learner may have reworded the question since, so the ref and the lesson decide.
  const taken = await db
    .update(parkedQuestion)
    .set({ answer, sources: sources ?? [], answeredAt: new Date() })
    .where(and(eq(parkedQuestion.learnerId, learnerId), eq(parkedQuestion.ref, ref), eq(parkedQuestion.lessonId, lesson)))
    .returning({ id: parkedQuestion.id });
  return taken.length ? { ok: true } : { ok: false, reason: "No parked question of this lesson has this ref" };
}

/** Checked once more on its way out: only this decides what becomes a link. */
export const showAnswer = (answer: string, sources: readonly string[]): Answer => ({
  html: readForeignMarkdown(answer).html,
  markdown: answer,
  sources: sources.map((source) => ({ title: source, url: httpsUrl(source) })),
});

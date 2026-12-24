import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { readForeignMarkdown } from "@/content";
import { getDb, parkedQuestion } from "@/db";
import { withoutHidden } from "@/text";

/** An answer from the provider, ready to show. */
export interface Answer {
  /** Safe HTML without links. */
  html: string;
  /** As it was sent. It is data from outside: only `rewriteMarkdown` may put it in a file. */
  markdown: string;
  sources: { title: string; url: string | null }[];
}

export type Taken = { ok: true } | { ok: false; reason: string };

/** Stops at a text that is too long: nothing else may read it. */
const line = (longest: number) =>
  z
    .string()
    .max(longest, { abort: true })
    .transform((text) => text.replace(/\r\n?/g, "\n"))
    .refine((text) => withoutHidden(text) === text, "has invisible characters");
/** Such as `&#x202e;`. Decoded, it can be any sign, also one that cannot be seen. */
const entity = /&(?:#\w+|[a-z]\w*);/i;
/** An answer that is allowed has a tenth of this. A dense table can have a hundred times more. */
const longestHtml = 60_000;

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
  // Goes into a query, and the database refuses signs that are not text.
  lesson: z.string().max(300).regex(/^[a-z\d]+(-[a-z\d]+)*$/, "is not the id of a lesson"),
  question: z.string().max(5000),
  answer: line(4000)
    .refine((text) => text.trim() !== "", "is empty")
    // The Templater plugin runs what stands in it, also in code.
    .refine((text) => !text.includes("<%"), "has a template command")
    .superRefine((text, context) => {
      const { html, words, hasLink, hasHtml } = readForeignMarkdown(text);
      if (html.length > longestHtml) context.addIssue({ code: "custom", message: "has a table that is too large" });
      // A little over the 200 of the format: not every program counts words the same way.
      if (words > 250) context.addIssue({ code: "custom", message: "is longer than 200 words" });
      if (hasLink) context.addIssue({ code: "custom", message: "has a link" });
      if (hasHtml || entity.test(text)) context.addIssue({ code: "custom", message: "has HTML" });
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

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Checked once more on its way out: only this decides what becomes a link, and how much there is. */
export function showAnswer(answer: string, sources: readonly string[]): Answer {
  const { html } = readForeignMarkdown(answer);
  return {
    // After decoding, so nothing hides behind an entity.
    html: withoutHidden(html.length > longestHtml ? `<p dir="auto">${escapeHtml(answer.slice(0, 4000))}</p>` : html),
    markdown: withoutHidden(answer),
    sources: sources.map((source) => ({ title: withoutHidden(source), url: httpsUrl(source) })),
  };
}

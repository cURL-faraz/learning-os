import { z } from "zod";
import { questionSchema } from "@/content";
import { withoutHidden } from "@/text";

/** A question with the lesson it is about. Only one from the bank says where it was before. */
export const quizQuestionSchema = z.object({ lessonId: z.string(), question: questionSchema, source: z.enum(["lesson", "quiz"]).optional() });
export type AskedQuestion = z.infer<typeof quizQuestionSchema>;

export interface QuizFile {
  day: string;
  title: string;
  questions: AskedQuestion[];
}

// The rules of the exchange for text, so that the app refuses what its check refuses.
const links = [
  /\b[a-z][a-z0-9+.-]*:\/\//i,
  /\b(?:mailto|javascript|data|vbscript|tel|file):\S/i,
  /\bwww\./i,
  /\]\(\s*<?[^\s)]*[/:.#]/,
  /^\s*\[[^\]]+\]:\s*\S/m,
  /\b[a-z0-9-]+\.(?:com|org|net|edu|gov|ir)\b/i,
  /\b[a-z0-9-]+\.(?:io|ai|dev|app|co|me|info|xyz|ly|gg|link|site)\/\w/i,
];
const html = /<[a-z/!?]|&(?:#\w+|[a-z]\w*);/i;
const email = /[^\s@]@[^\s@.]+\.[^\s@]/;

const text = (shortest: number, longest: number) =>
  z.string().superRefine((value, context) => {
    const report = (message: string) => { context.addIssue({ code: "custom", message }); };
    const length = Array.from(value.trim()).length;
    // Nothing else may read a text that is too long.
    if (length > longest || value.length > longest * 4) {
      report(`is longer than ${longest} characters`);
      return;
    }
    if (length < shortest) report(shortest === 1 ? "is empty" : `is shorter than ${shortest} characters`);
    if (withoutHidden(value) !== value) report("has invisible characters");
    const plain = value.normalize("NFKC");
    if (links.some((link) => link.test(plain))) report("has a link");
    if (html.test(plain)) report("has HTML");
    if (email.test(plain)) report("has an email address");
  });

/** Two texts that read the same are the same option. */
const read = (value: string) => value.normalize("NFC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/\s+/g, " ").trim();
const isUnique = (values: readonly string[]) => new Set(values.map(read)).size === values.length;

const id = z.string().max(80, "is too long").regex(/^[a-z\d]+(-[a-z\d]+)*$/, "is not an id");
const shared = {
  id: z.string().regex(/^\d{4}-\d{2}-\d{2}-[1-9]\d?$/, "must be the date of the quiz and a number"),
  lesson: id,
  nodes: z.array(id).min(1).max(5).refine(isUnique, "has one of them twice"),
  prompt: text(10, 600),
  explanation: text(20, 1000),
};
const options = z.array(text(1, 200)).min(3).max(5).refine(isUnique, "has one of them twice");
const notAnOption = { path: ["answer"], message: "is not one of the options" };

const fileSchema = z
  .strictObject({
    version: z.literal(1),
    date: z.string(),
    title: text(3, 100),
    author: z.string().regex(/^[a-z\d-]{1,30}$/, "must be a short name in small letters, digits and dashes"),
    questions: z
      .array(
        z.discriminatedUnion("kind", [
          z.strictObject({ ...shared, kind: z.literal("single"), options, answer: text(1, 200) }).refine(({ options, answer }) => options.includes(answer), notAnOption),
          z
            .strictObject({ ...shared, kind: z.literal("multiple"), options, answer: z.array(text(1, 200)).min(1).max(5).refine(isUnique, "has one of them twice") })
            .refine(({ options, answer }) => answer.every((one) => options.includes(one)), notAnOption),
          z.strictObject({ ...shared, kind: z.literal("short"), answer: text(1, 600) }),
        ]),
      )
      .min(3)
      .max(8),
  })
  .superRefine(({ date, questions }, context) => {
    questions.forEach(({ id }, index) => {
      const report = (message: string) => { context.addIssue({ code: "custom", path: ["questions", index, "id"], message }); };
      if (!id.startsWith(`${date}-`)) report("must be the date of the quiz and a number");
      if (questions.findIndex((other) => other.id === id) < index) report("is there twice");
    });
  });

const placeName = ([first, index, ...rest]: readonly PropertyKey[]) =>
  first === "questions" && typeof index === "number" ? [`Question ${index + 1}`, ...rest.slice(0, 1).map(String)].join(", ") : String(first ?? "The file");

/** Checks a quiz from outside for this day. All of it is data. A reason says what is wrong, and never repeats what is in the file. */
export function readQuizFile(day: string, content: unknown): { ok: true; quiz: QuizFile } | { ok: false; reason: string } {
  const parsed = fileSchema.safeParse(content);
  if (!parsed.success) {
    const reasons = parsed.error.issues.map(({ path, message, code }) => `${placeName(path)}: ${code === "unrecognized_keys" ? "has a field that is not known" : message}`);
    return { ok: false, reason: [...new Set(reasons)].slice(0, 5).join(". ") };
  }
  const { date, title, questions } = parsed.data;
  if (date !== day) return { ok: false, reason: "Its date is not the one in its name" };
  return { ok: true, quiz: { day, title, questions: questions.map(({ lesson, ...question }) => ({ lessonId: lesson, question })) } };
}

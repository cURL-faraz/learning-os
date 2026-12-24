import { z } from "zod";
import { callIn } from "@/python-call";

// Everything an author can write in the vault. Text is kept exactly as written, spaces included.

const id = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be an id: small letters, digits and single dashes");
const line = z.string().regex(/\S/, "must not be empty");
const difficulty = z.int().min(1).max(3);
const minutes = z.int().min(1);

function checkAnswer(question: { options: unknown; answer: unknown }, ctx: z.core.$RefinementCtx) {
  const { options, answer } = question;
  // Without a usable list of options, those problems are reported instead.
  if (!Array.isArray(options) || !options.every((option) => typeof option === "string")) return;
  const report = (path: PropertyKey[], message: string, fix: string) => {
    ctx.addIssue({ code: "custom", path, message, params: { fix } });
  };
  const known = new Set<unknown>();
  options.forEach((option, index) => {
    if (known.has(option)) report(["options", index], `Option "${option}" is there twice.`, "Make every option different.");
    known.add(option);
  });
  const seen = new Set<unknown>();
  const answers: unknown[] = Array.isArray(answer) ? answer : [answer];
  answers.forEach((entry, index) => {
    if (typeof entry !== "string") return;
    const path = Array.isArray(answer) ? ["answer", index] : ["answer"];
    if (!known.has(entry)) {
      report(path, `The answer "${entry}" is not one of the options.`, "Copy the option's text exactly.");
    } else if (seen.has(entry)) {
      report(path, `The answer "${entry}" is there twice.`, "Remove one of them.");
    }
    seen.add(entry);
  });
}
// Runs next to the field checks, so one pass reports everything.
const always = { when: () => true };

const questionFields = {
  id,
  prompt: line,
  explanation: line,
  /** Roadmap nodes this question gives evidence for. */
  nodes: z.array(id),
};
const options = z.array(z.string().min(1)).min(2);

/** Shared by lessons and quizzes. */
export const questionSchema = z.discriminatedUnion("kind", [
  z
    .strictObject({ ...questionFields, kind: z.literal("single"), options, answer: z.string() })
    .superRefine(checkAnswer, always),
  z
    .strictObject({
      ...questionFields,
      kind: z.literal("multiple"),
      options,
      answer: z.array(z.string()).min(1),
    })
    .superRefine(checkAnswer, always),
  z.strictObject({ ...questionFields, kind: z.literal("short"), /** A model answer. */ answer: line }),
]);
export type Question = z.infer<typeof questionSchema>;

export const exerciseSchema = z.strictObject({
  id,
  title: line,
  prompt: line,
  starter: z.string(),
  tests: z.array(z.strictObject({ name: line, code: line })).min(1),
  hints: z.array(line).default([]),
  solution: line,
  /** The call that shows best how the solution works, for the step-through. */
  trace: line.optional(),
}).superRefine(({ solution, trace }, ctx) => {
  if (trace === undefined || callIn(trace, solution)) return;
  ctx.addIssue({
    code: "custom",
    path: ["trace"],
    message: '"trace" calls nothing that the solution defines.',
    params: { fix: "Write one call of a function of the solution, such as double(2)." },
  });
});
export type Exercise = z.infer<typeof exerciseSchema>;

export const boardReferenceSchema = z.strictObject({ id });
export type BoardReference = z.infer<typeof boardReferenceSchema>;

/** The rest of a board description belongs to the board generator. */
export const boardDescriptionSchema = z.looseObject({ id });

export const sceneSchema = z.strictObject({
  type: line,
  props: z.record(z.string(), z.unknown()).default({}),
});
export type Scene = z.infer<typeof sceneSchema>;

/** The tokenizer cuts no more than this many UTF-16 units of a text; its own test compares the two. */
const longestCut = 1000;

const tokenizerGoalSchema = z
  .strictObject({
    /** Reached by exactly this text. */
    text: z.string().min(1).max(longestCut).optional(),
    /** Reached by any other text than the first with this many tokens. */
    tokens: z.int().min(1).optional(),
    /** Shown after "Yes: 1 token". */
    message: line,
    /** Shown when only the spaces are not right yet. */
    spaceHint: line.optional(),
  })
  .superRefine(({ text, tokens }, ctx) => {
    const report = (message: string, fix: string) => { ctx.addIssue({ code: "custom", message, params: { fix } }); };
    if (text === undefined && tokens === undefined) report("The goal has nothing to reach.", 'Add "text:" with the text to reach, or "tokens:" with a number of tokens.');
    if (text !== undefined && tokens !== undefined) report("The goal has both a text and a token count.", 'Keep one of "text:" and "tokens:".');
  });
export type TokenizerGoal = z.infer<typeof tokenizerGoalSchema>;

const tokenizerGuessSchema = z.strictObject({
  label: line,
  text: z.string().min(1).max(longestCut),
  /** Shown beside the real count, which comes from the tokenizer. */
  explanation: line.optional(),
});
export type TokenizerGuess = z.infer<typeof tokenizerGuessSchema>;

const tokenizerSchema = z
  .strictObject({
    /** What the learner starts with. */
    text: z.string(),
    goal: tokenizerGoalSchema.optional(),
    /** Opens on the merges instead of the tokens. */
    view: z.literal("merges").optional(),
    guesses: z.array(tokenizerGuessSchema).min(1).optional(),
  })
  .superRefine(({ text, goal, view, guesses }, ctx) => {
    if ([goal, view, guesses].filter((prop) => prop !== undefined).length > 1) {
      const message = 'This scene has more than one of "goal", "view" and "guesses".';
      ctx.addIssue({ code: "custom", message, params: { fix: "Keep one, and give the others their own step." } });
    }
    if (goal?.text === text) {
      const message = "The goal is the same as the text the learner starts with.";
      ctx.addIssue({ code: "custom", path: ["goal", "text"], message, params: { fix: "Change one of the two." } });
    }
  });

/** Fits beside a count on a phone. */
const longestLabel = 30;

const compareTextsSchema = z.strictObject({
  /** The learner can change every text. An empty one waits for theirs, and is left out of the comparison. */
  texts: z
    .array(z.strictObject({ label: line.max(longestLabel), text: z.string().max(longestCut) }))
    .min(2)
    .max(3)
    .superRefine((texts, ctx) => {
      texts.forEach(({ label }, index) => {
        if (texts.findIndex((other) => other.label === label) === index) return;
        const message = `The label "${label}" is there twice.`;
        ctx.addIssue({ code: "custom", path: [index, "label"], message, params: { fix: "Give every text its own label." } });
      });
    }),
});

/** The most and the steps that the scene's sliders have; its own test compares the two. */
const tokensPerCallSchema = z.int().min(100).max(5000).multipleOf(100, "must be a multiple of 100");

const historyCostSchema = z
  .strictObject({
    /** Where the slider for the number of calls starts. */
    calls: z.int().min(1).max(20),
    /** Where the slider for the tokens that each call adds to the history starts. */
    tokensPerCall: tokensPerCallSchema,
    /** Gives the learner the option to keep tool results short. A call then adds at most this many tokens. */
    shortTokensPerCall: z.int().min(1).optional(),
  })
  .superRefine(({ tokensPerCall, shortTokensPerCall }, ctx) => {
    if (shortTokensPerCall === undefined || shortTokensPerCall < tokensPerCall) return;
    const message = "Short tool results do not make a call smaller here.";
    ctx.addIssue({ code: "custom", path: ["shortTokensPerCall"], message, params: { fix: 'Use a number below "tokensPerCall".' } });
  });

export type SceneTypes = Readonly<Record<string, z.ZodType>>;
/** Every scene type an author may use, with the schema of its props. `src/scenes` must draw each one, or it does not compile. */
export const knownScenes = {
  tokenizer: tokenizerSchema,
  "compare-texts": compareTextsSchema,
  "history-cost": historyCostSchema,
} satisfies SceneTypes;
/** The props of every known scene, by type. */
export type SceneProps = { [Type in keyof typeof knownScenes]: z.infer<(typeof knownScenes)[Type]> };

export const sourceSchema = z.strictObject({
  id,
  title: line,
  kind: z.enum(["book", "docs", "paper", "article"]),
  url: z.url({ protocol: /^https?$/, error: "must be a full https:// address" }).optional(),
});
export type Source = z.infer<typeof sourceSchema>;

export const lessonHeaderSchema = z.strictObject({
  id,
  title: line,
  summary: line,
  /** Minutes. */
  timeBox: minutes,
  difficulty,
  outcome: line,
  /** What to remember, for the lesson's cheat sheet. */
  keyPoints: z.array(line.max(200)).min(3).max(7).optional(),
  sources: z.array(sourceSchema),
});

/** What the file's header may hold. Obsidian writes `tags` and `aliases`; the app has no use for them. */
export const lessonFrontmatterSchema = lessonHeaderSchema
  .extend({ tags: z.unknown().optional(), aliases: z.unknown().optional() })
  .transform(({ id, title, summary, timeBox, difficulty, outcome, keyPoints, sources }) => ({
    id,
    title,
    summary,
    timeBox,
    difficulty,
    outcome,
    ...(keyPoints && { keyPoints }),
    sources,
  }));

/** Safe to insert in a page: made from Markdown on the server, without raw HTML or script links. */
const html = z.string();

/** One piece of a step's core, in the order it was written. */
export const partSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), html }),
  z.strictObject({ kind: z.literal("board"), board: boardReferenceSchema }),
  z.strictObject({ kind: z.literal("scene"), scene: sceneSchema }),
  z.strictObject({ kind: z.literal("exercise"), exercise: exerciseSchema }),
  z.strictObject({ kind: z.literal("question"), question: questionSchema }),
]);
export type Part = z.infer<typeof partSchema>;

export const stepSchema = z.strictObject({
  title: line,
  core: z.array(partSchema),
  underTheHood: z.strictObject({ html, readingMinutes: minutes }).nullable(),
  /** Where the step comes from; `detail` holds chapter and page as HTML, or nothing. */
  sources: z.array(z.strictObject({ source: sourceSchema, detail: html })),
});
export type Step = z.infer<typeof stepSchema>;

export const lessonSchema = lessonHeaderSchema.extend({ steps: z.array(stepSchema).min(1) });
export type Lesson = z.infer<typeof lessonSchema>;

export const nodeSchema = z.strictObject({
  id,
  title: line,
  /** Without a lesson the node is "coming". */
  lesson: id.optional(),
  depth: z.enum(["job-ready", "deep"]),
  minutes,
  difficulty,
  demand: z.number().min(0).max(1).optional(),
  requires: z.array(id).default([]),
});
export const layerSchema = z.strictObject({ id, title: line, nodes: z.array(nodeSchema) });
export const roadmapSchema = z.strictObject({ id, title: line, layers: z.array(layerSchema).min(1) });
export type RoadmapNode = z.infer<typeof nodeSchema>;
export type Layer = z.infer<typeof layerSchema>;
export type Roadmap = z.infer<typeof roadmapSchema>;

import { z } from "zod/mini";

// What an attempt keeps besides "passed": the code and its results. The browser makes them, the server
// checks them and the database holds them, so their shape and size are decided here, once.

/** About 500 lines. An exercise needs far less. */
export const CODE_LIMIT = 20_000;
const TESTS_LIMIT = 100;
const NAME_LIMIT = 300;
const MESSAGE_LIMIT = 1_000;

const failure = {
  message: z.nullable(z.string().check(z.maxLength(MESSAGE_LIMIT))),
  /** The learner's own line: where it failed, or where their function returned a wrong value. */
  line: z.nullable(z.object({ number: z.int().check(z.positive()), is: z.enum(["failed", "returned"]) })),
};

/** Without what the code printed and Python's full message, which can be long and come back with a run. */
export const resultsSchema = z.object({
  ending: z.enum(["finished", "time-limit", "crashed"]),
  /** The tests as they were then; the exercise may have been edited since. `result` is null for one that did not finish. */
  tests: z
    .array(z.object({ name: z.string().check(z.maxLength(NAME_LIMIT)), result: z.nullable(z.object({ passed: z.boolean(), ...failure })) }))
    .check(z.maxLength(TESTS_LIMIT)),
  /** The test that started last. */
  lastStarted: z.nullable(z.int().check(z.nonnegative())),
  /** Why the code could not be loaded, so that no test ran. */
  problem: z.nullable(z.object(failure)),
});
export type Results = z.infer<typeof resultsSchema>;

export const codeSchema = z.string().check(z.maxLength(CODE_LIMIT));

/** One run of an exercise's tests by the learner. */
export interface Attempt {
  /** Made in the browser, so that saving it twice keeps one. */
  id: string;
  passed: boolean;
  durationMs: number;
  /** Null when it was not saved: it was too long, or the attempt is from before code was saved. */
  code: string | null;
  /** Null for an attempt from before they were saved. */
  results: Results | null;
}

export interface SavedAttempt extends Omit<Attempt, "durationMs" | "results"> {
  /** Unreadable when another version of the app saved them in a shape this one does not know. */
  results: Results | "unreadable" | null;
  attemptedAt: Date;
}

/** An exercise's latest attempts, newest first. */
export interface AttemptList {
  attempts: SavedAttempt[];
  /** There are older ones that are not here. */
  hasMore: boolean;
}

/** Cuts what a run gave to the size that is kept. Code is never cut: half of it would be worse than none. */
export function toKeep(code: string, results: Results): Pick<Attempt, "code" | "results"> {
  // By name, because what a run gives also has Python's full message.
  const cut = ({ message, line }: NonNullable<Results["problem"]>) => ({ message: message?.slice(0, MESSAGE_LIMIT) ?? null, line });
  return {
    code: code.length > CODE_LIMIT ? null : code,
    results: {
      ...results,
      tests: results.tests.slice(0, TESTS_LIMIT).map(({ name, result }) => ({ name: name.slice(0, NAME_LIMIT), result: result && { passed: result.passed, ...cut(result) } })),
      problem: results.problem && cut(results.problem),
    },
  };
}

import { z } from "zod/mini";

// What the sandbox tells the page, one JSON line per event. The learner's code can send lines too,
// so nothing here is trusted: every line is checked and cut to size, and is only ever shown as text.

const OUTPUT_LIMIT = 20_000;
const TEXT_LIMIT = 5_000;

const text = z.string().check(z.overwrite((value) => value.slice(0, TEXT_LIMIT)));
export const failure = {
  message: text,
  /** The learner's own line: where it failed, or where their function returned a wrong value. */
  line: z.nullable(z.object({ number: z.int().check(z.positive()), is: z.enum(["failed", "returned"]) })),
  /** Python's full message, tracebacks included. */
  detail: z.nullable(text),
};
const resultSchema = z.object({ passed: z.boolean(), ...failure, message: z.nullable(text) });
const test = z.int().check(z.nonnegative());

const eventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("output"), text: z.string(), isCut: z.boolean() }),
  z.object({ kind: z.literal("test"), test }),
  z.object({ kind: z.literal("result"), test, ...resultSchema.shape }),
  /** The code could not be loaded, so no test ran. */
  z.object({ kind: z.literal("problem"), ...failure }),
  z.object({ kind: z.literal("done") }),
]);

export type TestResult = z.infer<typeof resultSchema>;
export type Problem = Omit<TestResult, "passed" | "message"> & { message: string };

export interface RunReport {
  /** By position in the exercise; null for a test that did not finish. */
  tests: (TestResult | null)[];
  /** The test that started last. */
  lastStarted: number | null;
  problem: Problem | null;
  output: string;
  isOutputCut: boolean;
  isDone: boolean;
}

/** Builds the report of one run from its lines. */
export function collect(testCount: number): { add: (line: string) => void; readonly current: RunReport } {
  const current: RunReport = {
    tests: Array.from({ length: testCount }, () => null),
    lastStarted: null,
    problem: null,
    output: "",
    isOutputCut: false,
    isDone: false,
  };

  function add(line: string) {
    const event = parse(line);
    if (!event || ("test" in event && event.test >= testCount)) return;
    switch (event.kind) {
      case "output": {
        const output = current.output + event.text;
        current.output = output.slice(0, OUTPUT_LIMIT);
        current.isOutputCut ||= event.isCut || output.length > OUTPUT_LIMIT;
        break;
      }
      case "test":
        current.lastStarted = event.test;
        break;
      case "result": {
        const { passed, message, line, detail } = event;
        current.tests[event.test] = { passed, message, line, detail };
        break;
      }
      case "problem":
        current.problem = { message: event.message, line: event.line, detail: event.detail };
        break;
      case "done":
        current.isDone = true;
        break;
    }
  }
  return { add, current };
}

function parse(line: string) {
  try {
    return eventSchema.safeParse(JSON.parse(line)).data;
  } catch {
    return undefined;
  }
}

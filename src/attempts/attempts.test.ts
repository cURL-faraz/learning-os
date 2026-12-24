import { expect, test } from "vitest";
import { CODE_LIMIT, codeSchema, resultsSchema, toKeep, type Results } from "./index";

const long = "x".repeat(50_000);
const failed = { passed: false, message: long, line: { number: 2, is: "failed" as const } };
const results: Results = {
  ending: "finished",
  tests: Array.from({ length: 150 }, () => ({ name: long, result: failed })),
  lastStarted: 1,
  problem: { message: long, line: null },
};

test("whatever a run gave, what is kept fits the limits", () => {
  const kept = toKeep("a = 1", results);
  expect(resultsSchema.safeParse(results).success).toBe(false);
  expect(resultsSchema.parse(kept.results)).toEqual(kept.results);
  expect(kept.code).toBe("a = 1");
  // A run has it for each failure.
  const detail = "Traceback";
  const run = { ...results, tests: [{ name: "t", result: { ...failed, detail } }], problem: { message: "m", line: null, detail } };
  expect(JSON.stringify(toKeep("a", run))).not.toContain(detail);
});

test("code over the limit is left out whole", () => {
  const most = "x".repeat(CODE_LIMIT);
  expect(toKeep(most, results).code).toBe(most);
  expect(toKeep(`${most}x`, results).code).toBeNull();
  expect(codeSchema.safeParse(`${most}x`).success).toBe(false);
});

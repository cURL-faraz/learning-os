import { expect, test } from "vitest";
import type { Exercise } from "@/content";
import { callsOf } from "./calls";

const exercise = (codes: string[], trace?: string): Exercise => ({
  id: "e", title: "T", prompt: "P", starter: "", hints: [], solution: "def join(a, b):\n    return a + b\n\nclass Box:\n    pass\n",
  tests: codes.map((code, index) => ({ name: `test ${index + 1}`, code })),
  ...(trace !== undefined && { trace }),
});
const labels = (...args: Parameters<typeof exercise>) => callsOf(exercise(...args)).map(({ label }) => label);

test("each test gives the call it makes, brackets in texts and other names left alone", () => {
  expect(labels([
    "got = join('(', \"b)\")\nassert got == 'x', f'join() gave {got}'",
    "# join(0, 0)\nassert my_join(1) == x.join(2) == join(\n    (1, 2),\n    [3],\n)",
    "assert True",
  ])).toEqual(["join('(', \"b)\")", "join( (1, 2), [3], )", "test 3"]);
});

test("the exercise's own call comes first, and a call that is there twice says which test it is from", () => {
  expect(labels(["join(1, 2)", "b = Box()\nb.a = 1", "b = Box()\nb.a = 2"], "join(1, 2)")).toEqual(["join(1, 2)", "Box()", "Box() · test 3"]);
});

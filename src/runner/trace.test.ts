import { readFileSync } from "node:fs";
import { loadPyodide, type PyodideAPI } from "pyodide";
import { beforeAll, expect, test } from "vitest";
import { collectTrace, sayStep, type Trace, type TraceStep } from "./trace";

// The real tracer of the sandbox, in the real Python. Stopping a run needs a browser: e2e/step-through.spec.ts.

let python: PyodideAPI;
beforeAll(async () => {
  python = await loadPyodide();
  python.runPython(["harness.py", "tracer.py"].map((name) => readFileSync(`src/runner/sandbox/${name}`, "utf8")).join(""));
});

function record(code: string, call: string): Trace & { lines: string[] } {
  const lines: string[] = [];
  const start = python.runPython("trace") as (code: string, call: string, send: (line: string) => void) => void;
  start(code, call, (line) => {
    lines.push(line);
  });
  const collected = collectTrace();
  for (const line of lines) collected.add(line);
  expect(collected.isDone).toBe(true);
  return { ...collected.trace, lines };
}
const story = ({ steps }: Trace) => steps.map((step) => `${step.lines[0]} ${sayStep(step)}`);
const valueOf = (step: TraceStep | undefined, name: string) => step?.variables.find((variable) => variable.name === name)?.value;

test("a loop shows each round, and an earlier step keeps what a list held then", () => {
  const trace = record(
    "def big(xs):\n    result = []\n    for x in xs:\n        if x > 1:\n            result.append(x)\n    return result\n",
    "assert big([1, 2, 3]) == [2, 3]",
  );
  expect(story(trace)).toEqual([
    "1 big starts with xs = [1, 2, 3].",
    "2 result is now [].",
    "3 x is now 1.",
    "4 The condition is false.",
    "3 x is now 2.",
    "4 The condition is true.",
    "5 result is now [2].",
    "3 x is now 3.",
    "4 The condition is true.",
    "5 result is now [2, 3].",
    "3 The loop is over.",
    "6 big gives back [2, 3].",
  ]);
  expect(trace.steps.map((step) => valueOf(step, "result"))).toEqual([
    undefined, "[]", "[]", "[]", "[]", "[]", "[2]", "[2]", "[2]", "[2, 3]", "[2, 3]", "[2, 3]",
  ]);
  expect(trace.steps[9]?.variables.find(({ name }) => name === "result")).toMatchObject({ change: "changed", was: "[2]" });
});

test("a nested call shows who called whom, and a caller sees its list changed in place", () => {
  const trace = record("def add(box, x):\n    box.append(x)\n\ndef fill():\n    box = {'a': []}\n    add(box['a'], 1)\n    return box\n", "fill()");
  expect(story(trace)).toEqual([
    "4 fill starts.",
    "5 box is now {'a': []}.",
    "1 add starts with box = [] and x = 1.",
    "2 box is now [1].",
    "2 add is finished and gives back None.",
    "6 box is now {'a': [1]}.",
    "7 fill gives back {'a': [1]}.",
  ]);
  expect(trace.steps[3]?.stack).toEqual([{ call: "fill()", line: 6 }, { call: "add([], 1)", line: 2 }]);
});

test("recursion shows each call with its own values", () => {
  const trace = record("def fact(n):\n    if n == 0:\n        return 1\n    return n * fact(n - 1)\n", "fact(2)");
  expect(story(trace).slice(-3)).toEqual(["3 fact gives back 1.", "4 fact gives back 1.", "4 fact gives back 2."]);
  expect(trace.steps.at(-3)?.stack.map(({ call }) => call)).toEqual(["fact(2)", "fact(1)", "fact(0)"]);
  expect(trace.steps.slice(-3).map((step) => valueOf(step, "n"))).toEqual(["0", "1", "2"]);
});

test("a comprehension over several lines is one part, with a step for each item", () => {
  const trace = record("def f(n):\n    squares = [\n        x * x\n        for x in range(n)\n    ]\n    return {s: 0 for s in squares}\n", "f(2)");
  expect(story(trace)).toEqual([
    "1 f starts with n = 2.",
    "2 x is now 0.",
    "2 x is now 1.",
    "2 squares is now [0, 1].",
    "6 s is now 0.",
    "6 s is now 1.",
    "6 f gives back {0: 0, 1: 0}.",
  ]);
  expect(trace.steps[1]?.lines).toEqual([2, 5]);
});

test("a generator waits and goes on, and one that is left early ends without a step", () => {
  const code = "def count(n):\n    while n:\n        yield n\n        n -= 1\n\ndef f():\n    for x in count(1):\n        print(x)\n    for y in count(5):\n        break\n    return sum(z for z in [3])\n";
  expect(story(record(code, "f()"))).toEqual([
    "6 f starts.",
    "1 count starts with n = 1.",
    "2 The condition is true.",
    "3 count hands out 1, then waits.",
    "7 x is now 1.",
    "8 It prints “1”.",
    "3 count goes on where it waited.",
    "4 n is now 0.",
    "2 The condition is false.",
    "2 count has nothing more to hand out.",
    "7 The loop is over.",
    "1 count starts with n = 5.",
    "2 The condition is true.",
    "3 count hands out 5, then waits.",
    "9 y is now 5.",
    "10 The loop ends here.",
    "11 The generator hands out 3, then waits.",
    "11 f gives back 3.",
  ]);
});

test("an error shows where it starts, whom it reaches and who catches it", () => {
  const code = "def bad(x):\n    return 1 / x\n\ndef f():\n    try:\n        bad(0)\n    except ValueError:\n        pass\n    except ZeroDivisionError as e:\n        got = str(e)\n    finally:\n        done = True\n    raise KeyError('k')\n";
  const trace = record(code, "f()");
  expect(story(trace)).toEqual([
    "4 f starts.",
    "1 bad starts with x = 0.",
    "2 This line stops with ZeroDivisionError: division by zero.",
    "6 The error comes back to this line: ZeroDivisionError: division by zero.",
    "7 This does not catch the error.",
    "9 The error is caught here.",
    "10 got is now 'division by zero'.",
    "12 done is now True.",
    "13 This line stops with KeyError('k').",
  ]);
  expect(trace.problem).toBeNull();
});

test("match, break, continue, with, methods, closures and names outside functions", () => {
  const code = `import io
seen = {}

class Box:
    __slots__ = ("items",)

    def __init__(self):
        self.items = []

    def put(self, x):
        self.items.append(x)

def f(xs):
    global last
    box = Box()

    def keep(x):
        nonlocal box
        box.put(x)

    for x in xs:
        match x:
            case [a, *_]:
                keep(a)
                continue
            case _:
                last = x
                break
    with io.StringIO() as out:
        seen["done"] = True
`;
  const told = story(record(code, "f([[1], 2])"));
  expect(told).toEqual(expect.arrayContaining([
    "15 box is now Box(items=[]).",
    "8 self is now Box(items=[]).",
    "8 Box.__init__ is finished.",
    "17 Python now knows keep.",
    "23 a is now 1.",
    "11 self is now Box(items=[1]).",
    "25 On to the next round.",
    "23 This case does not fit.",
    "26 This case fits.",
    "27 last is now 2.",
    "28 The loop ends here.",
    "30 seen is now {'done': True}.",
  ]));
});

test("asyncio code can be stepped through", () => {
  const trace = record("async def g():\n    return 1\n\nasync def f():\n    x = await g()\n    return x\n", "c = f()\ntry:\n    c.send(None)\nexcept StopIteration as e:\n    assert e.value == 1");
  expect(story(trace)).toEqual(["4 f starts.", "1 g starts.", "2 g gives back 1.", "5 x is now 1.", "6 f gives back 1."]);
});

test("code outside functions is shown only when the call runs nothing else", () => {
  expect(story(record("total = 0\nfor n in [1, 2]:\n    total += n\nprint(total)\n", "assert total == 3"))).toEqual([
    "1 total is now 0.", "2 n is now 1.", "3 total is now 1.", "2 n is now 2.", "3 total is now 3.", "2 The loop is over.", "4 It prints “3”.",
  ]);
  const { steps } = record("LIMIT = 2\nprint('x')\ndef f():\n    return LIMIT\n", "got = f()\nassert got == 1");
  expect(steps.map((step) => [step.in, step.printed])).toEqual([["f", ""], ["f", ""]]);
  expect(steps[0]?.variables).toEqual([{ name: "LIMIT", value: "2", change: null, was: null, isOutside: true }]);
});

test("code that cannot run says why", () => {
  expect(record("def f(:\n", "f()").problem).toMatchObject({ line: { number: 1, is: "failed" } });
  expect(record("x = 1", "f()").problem?.message).toBe("The test needs “f”, but your code does not define it.");
});

test("an endless loop ends with a cut trace, also one that shows nothing or never ends its calls", () => {
  const counting = record("def f():\n    n = 0\n    while True:\n        n += 1\n", "f()");
  expect(counting.isCut).toBe(true);
  expect(counting.steps).toHaveLength(1_000);
  expect(valueOf(counting.steps.at(-1), "n")).toBe("499");
  expect(record("def f():\n    while True:\n        pass\n", "f()")).toMatchObject({ isCut: true });
  expect(record("while True:\n    pass\n", "f()")).toMatchObject({ isCut: true, problem: null });
  const deep = record("def f(n):\n    return f(n + 1)\n", "f(0)");
  expect(deep.steps.length).toBeGreaterThan(300);
  expect(deep.steps.at(-1)?.stack).toHaveLength(8);
  expect(deep.steps.at(-1)?.deeper).toBeGreaterThan(200);
  expect(record("f = lambda n: f(n)\n", "try:\n    f(1)\nexcept RecursionError:\n    pass").problem).toBeNull();
});

test("no value can break, stop or change a run, and no code of the learner runs to show it", () => {
  const code = `import collections, enum
class Bad:
    def __init__(self):
        self.x = 1
    def __repr__(self):
        raise SystemExit
    __str__ = __repr__
    def __getattribute__(self, name):
        while True: pass
    @property
    def __class__(self):
        while True: pass
    def __eq__(self, other):
        while True: pass
    def __hash__(self):
        while True: pass
class Loud(list):
    def __iter__(self):
        while True: pass
    def __len__(self):
        while True: pass
class BadError(Exception):
    def __str__(self):
        while True: pass
class Hue(enum.Enum):
    RED = 1
Point = collections.namedtuple("Point", "x y")

def f():
    bad = [Bad(), Loud([1])]
    own = []
    own.append(own)
    long = list(range(1_000_000))
    text = "é" * 1_000_000
    number = 10 ** 100_000
    nested = [[[[[[[[[1]]]]]]]]]
    wide = [list(range(100)) for _ in range(100)]
    row = [0] * 100
    row[50] = 1
    mixed = (Hue.RED, Point(1, 2), collections.Counter("aab"), {1: None}.keys(), print, len, Hue, set(), (1,), b"\\x00", 1.5)
    lone = "\\ud800"
    raise BadError("no")
`;
  const { steps, lines } = record(code, "f()");
  const last = steps.at(-1);
  expect(last && sayStep(last)).toBe("This line stops with BadError: no.");
  expect(valueOf(last, "bad")).toBe("[Bad(x=1), Loud([1])]");
  expect(valueOf(last, "own")).toBe("[…]");
  expect(valueOf(last, "long")).toBe("[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, … 999,980 more …]");
  expect(valueOf(last, "text")).toMatch(/é' \(1,000,000 long\)$/);
  expect(valueOf(last, "number")).toBe("<a number with about 100001 digits>");
  expect(valueOf(last, "mixed")).toBe("(Hue.RED, Point(x=1, y=2), Counter({'a': 2, 'b': 1}), dict_keys([1]), <function print>, <function len>, <class Hue>, set(), (1,), b'\\x00', 1.5)");
  expect(steps.map(sayStep)).toContain("row changed in a part that is not shown.");
  for (const step of steps) for (const { value } of step.variables) expect(value.length).toBeLessThan(260);
  expect(Math.max(...lines.map(({ length }) => length))).toBeLessThan(64 * 1024);
});

test("many variables keep to a limit that never leaves out what changed", () => {
  const code = `def f():\n${Array.from({ length: 50 }, (_, n) => `    v${n} = "${"x".repeat(180)}"\n`).join("")}    v0 = 1\n`;
  const { steps, lines } = record(code, "f()");
  const changed = steps.at(-2);
  expect(changed?.variables).toHaveLength(30);
  expect(changed?.hidden).toBe(20);
  expect(changed?.variables[0]).toMatchObject({ name: "v0", value: "1", change: "changed" });
  expect(Math.max(...lines.map(({ length }) => length))).toBeLessThan(64 * 1024);
});

test("only the learner's code is followed, not the library or the harness", () => {
  const { steps } = record("import json, textwrap\ndef f():\n    a = json.dumps({'a': [1]})\n    return textwrap.dedent(a)\n", "f()");
  expect(steps.map((step) => step.in)).toEqual(["f", "f", "f"]);
});

test("lines that the learner's code sends itself are checked", () => {
  const { add, trace } = collectTrace();
  add("no JSON");
  add(JSON.stringify({ kind: "steps", steps: [{ what: "line", lines: [0, "x"] }] }));
  add(JSON.stringify({ kind: "result", test: 0, passed: true }));
  expect(trace.steps).toEqual([]);
});

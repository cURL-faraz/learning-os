import { readFileSync } from "node:fs";
import { loadPyodide, type PyodideAPI } from "pyodide";
import { beforeAll, expect, test } from "vitest";
import { collectTrace, sayStep, longerValue, type Trace, type TraceStep } from "./trace";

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
    "9 The error is caught here. e is now ZeroDivisionError('division by zero').",
    "10 got is now 'division by zero'.",
    "12 done is now True.",
    "13 This line stops with KeyError: 'k'.",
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
    "23 This case fits. a is now 1.",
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
  expect(steps[0]?.variables).toEqual([{ name: "LIMIT", value: "2", change: null, was: null, isInner: false, isOutside: true }]);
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
  const error = deep.steps.findIndex(({ what }) => what === "error");
  expect(deep.isCut).toBe(false);
  expect(deep.steps[error]?.stack).toHaveLength(8);
  expect(deep.steps[error]?.deeper).toBeGreaterThan(900);
  expect(deep.steps[error]?.skipped).toBeGreaterThan(50);
  expect(story(deep).slice(error)).toEqual([
    "2 Your code keeps calling itself and never stops (RecursionError).",
    ...Array<string>(4).fill("2 The error comes back to this line."),
  ]);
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

// Each of these once told something untrue.

test("a header is told once, over several lines or with a comprehension in it", () => {
  const code = `def f(xs, pair):
    if (len(xs) > 1
            and (xs[0], xs[1]) == pair):
        i = 0
    for a, b in zip(
        [1],
        [2],
    ):
        i = a
    if all([x == 1 for x in xs]):
        i = 5
    while sum([x for x in xs]) > 1:
        xs.pop()
`;
  expect(story(record(code, "f([1, 2], (1, 2))"))).toEqual([
    "1 f starts with xs = [1, 2] and pair = (1, 2).",
    "2 The condition is true.",
    "4 i is now 0.",
    "5 a is now 1 and b is now 2.",
    "9 i is now 1.",
    "5 The loop is over.",
    "10 x is now 1.",
    "10 x is now 2.",
    "10 The condition is false.",
    "12 x is now 1.",
    "12 x is now 2.",
    "12 The condition is true.",
    "13 xs is now [1].",
    "12 x is now 1.",
    "12 The condition is false.",
    "12 f is finished and gives back None.",
  ]);
});

test("a recursion without an end shows its error, and who catches it", () => {
  const trace = record("def g(n):\n    return g(n + 1)\ndef f():\n    try:\n        g(0)\n    except RecursionError:\n        x = 1\n    return x\n", "f()");
  expect(trace.isCut).toBe(false);
  expect(story(trace).slice(-5)).toEqual([
    "2 The error comes back to this line.",
    "5 The error comes back to this line.",
    "6 The error is caught here.",
    "7 x is now 1.",
    "8 f gives back 1.",
  ]);
  // One that does end is not told as an error.
  expect(story(record("def f(n):\n    if n == 0:\n        return 0\n    return 1 + f(n - 1)\n", "f(400)")).at(-1)).toBe("4 f gives back 400.");
  expect(story(record("import sys\ndef f():\n    return sys.getrecursionlimit()\n", "f()")).at(-1)).toBe("3 f gives back 1000.");
});

test("code on the line of its function, condition or loop is told apart from it", () => {
  expect(story(record("class Box:\n    def put(self, x): self.x = x\ndef f(n): return n * 2\n", "Box().put(1); f(2)"))).toEqual([
    "2 Box.put starts with x = 1.", "2 self is now Box(x=1).", "2 Box.put is finished and gives back None.", "3 f starts with n = 2.", "3 f gives back 4.",
  ]);
  const code = "def f(n):\n    if n == 0: return 1\n    for x in range(2): n += x\n    while n > 1: n -= 2\n    if n: pass\n    for x in range(1): continue\n";
  expect(story(record(code, "f(0)")).slice(1)).toEqual(["2 The condition is true.", "2 f gives back 1."]);
  expect(story(record(code, "f(1)")).slice(1)).toEqual([
    "2 The condition is false.", "3 x is now 0.", "3 n is still 1.", "3 x is now 1.", "3 n is now 2.", "3 The loop is over.",
    "4 The condition is true.", "4 n is now 0.", "4 The condition is false.", "5 The condition is false.",
    "6 x is now 0.", "6 On to the next round.", "6 The loop is over.", "6 f is finished and gives back None.",
  ]);
});

test("what changed is told, and what the tracer cannot see is not denied", () => {
  const code = `import io
class Box:
    count = 0
def f():
    Box.count += 1
    f.calls = 1
    big = list(range(3000))
    big[1500] = 7
    big[1500] = 7
    row = [1000] * 100
    row[50] = 999 + 1
    deep = [[[[[[[[[1]]]]]]]]]
    deep[0][0][0][0][0][0][0][0][0] = 2
    it = iter([1, 2])
    next(it)
    out = io.StringIO()
    out.write("a")
    huge = [0] * 100_000
    huge[500] = 1
    print()
    has = True
    has = True
`;
  const told = story(record(code, "f()"));
  const nothing = "This line ran. Nothing shown here changed.";
  expect(told).toEqual(expect.arrayContaining([
    "5 Box.count is now 1.", "6 f.calls is now 1.", "8 big changed in a part that is not shown.", `9 ${nothing}`, `11 ${nothing}`,
    "13 deep changed in a part that is not shown.", `15 ${nothing}`, "17 out is now <StringIO 'a'>.", `19 ${nothing}`,
    "20 It prints an empty line.", "22 has is still True.",
  ]));
});

test("an error raised again and one that leaves after a finally are told", () => {
  expect(story(record("def f():\n    try:\n        [][0]\n    except IndexError:\n        raise\n", "f()")).slice(-2)).toEqual([
    "4 The error is caught here.", "5 This line raises the error again: IndexError: list index out of range.",
  ]);
  expect(story(record("def f():\n    try:\n        [][0]\n    finally:\n        z = 1\n", "f()")).slice(-2)).toEqual(["5 z is now 1.", "5 f ends with the error."]);
});

test("a function starts only with what the call gives it", () => {
  const code = "def outer(x):\n    def inner(y):\n        return x + y\n    return inner\ndef deco(fn):\n    def wrap(*args):\n        return fn(*args)\n    return wrap\n@deco\n@deco\ndef k(a):\n    return a\n";
  const trace = record(code, "outer(5)(2); k(1)");
  expect(story(trace)).toEqual(expect.arrayContaining(["2 inner starts with y = 2.", "6 wrap starts with args = (1,)."]));
  expect(trace.steps.find((step) => step.in === "inner")?.variables).toEqual([
    { name: "y", value: "2", change: "new", was: null, isInner: false, isOutside: false }, { name: "x", value: "5", change: null, was: null, isInner: false, isOutside: true },
  ]);
  const setup = story(record(`${code}total = 1\n`, "1"));
  expect(setup.filter((said) => said.includes("knows k"))).toEqual(["11 Python now knows k."]);
  expect(setup.at(-2)).toBe("11 Python now knows k.");
});

test("an iterator that is empty shows its StopIteration, but a loop's own end is no error", () => {
  const code = "def first(it): return next(it)\ndef f(it):\n    for x in it: pass\n    try:\n        return first(it)\n    except StopIteration:\n        it.__next__()\n";
  expect(story(record(code, "f(iter([]))"))).toEqual([
    "2 f starts with it = <list_iterator>.",
    "3 The loop is over.",
    "1 first starts with it = <list_iterator>.",
    "1 This line stops with StopIteration.",
    "5 The error comes back to this line: StopIteration.",
    "6 The error is caught here.",
    "7 This line stops with StopIteration.",
  ]);
});

test("a generator that is closed runs its last lines, and a return waits for a finally", () => {
  expect(story(record("def g():\n    try:\n        yield 1\n    finally:\n        print('bye')\ndef f():\n    for x in g():\n        break\n", "f()")).slice(4)).toEqual([
    "5 g is not needed any more, so its last lines run.", "5 It prints “bye”.", "8 The loop ends here.", "8 f is finished and gives back None.",
  ]);
  expect(story(record("def f():\n    try:\n        return 1\n    finally:\n        print('z')\n", "f()")).slice(1)).toEqual([
    "3 Other lines run before the function ends.", "5 It prints “z”.", "5 f gives back 1.",
  ]);
});

test("a case whose condition fails does not fit", () => {
  const code = "def f(p):\n    match p:\n        case (a, b) if a > b:\n            return 'x'\n        case (a, b):\n            return 'y'\n";
  expect(story(record(code, "f((1, 2))")).slice(1)).toEqual(["3 This case does not fit. a is now 1 and b is now 2.", "5 This case fits.", "6 f gives back 'y'."]);
});

test("messages, long values and printed text are whole or say what is missing", () => {
  const advice = record("def f():\n    input('?')\n", "f()").steps.at(-1);
  expect(advice && sayStep(advice)).toMatch(/Put th…$/);
  expect(advice && longerValue(advice)).toBe("RuntimeError: input() does not work here. Put the value in your code instead.");
  expect(story(record("def f():\n    exit()\n", "f()")).at(-1)).toBe("2 Your code called exit(), which ends the program. Remove that call.");
  const { steps } = record("def f():\n    print('x' * 1500)\n    print('y')\n    return 'ab' * 40\n", "f()");
  expect(steps.map(({ printed }) => printed).join("")).toBe(`${"x".repeat(1000)}\n… (501 more characters are not shown) …\ny\n`);
  expect(steps.slice(-1).map(longerValue)).toEqual([`'${"ab".repeat(40)}'`]);
  expect(valueOf(record("def f():\n    s = '👩‍👩‍👧 a\\u200db'\n", "f()").steps.at(-1), "s")).toBe("'👩‍👩‍👧 a\\u200db'");
});

test("a comprehension's own name does not pass for the function's", () => {
  const trace = record("def f():\n    x = 5\n    y = [x for x in range(2)]\n    len([z for z in y])\n    return x\n", "f()");
  expect(story(trace).slice(1)).toEqual([
    "2 x is now 5.", "3 x inside the brackets is now 0.", "3 x inside the brackets is now 1.", "3 y is now [0, 1].",
    "4 z is now 0.", "4 z is now 1.", "4 This line ran. Nothing shown here changed.", "5 f gives back 5.",
  ]);
});

test("a name outside the function is not mixed up with the same name inside", () => {
  const code = "n = 10\ntokens = ['z']\nx = 1\ndef f(n):\n    n = n\n    return n\ndef merge(tokens, pair):\n    global x\n    x = x\n    n = 0\n    grow()\n    del n\ndef grow():\n    global n\n    n += 1\n";
  expect(story(record(code, "f(3); merge(['a'], 'b')"))).toEqual([
    "4 f starts with n = 3.", "5 n is still 3.", "6 f gives back 3.",
    "7 merge starts with tokens = ['a'] and pair = 'b'.", "9 x is still 1.", "10 n is now 0.",
    "13 grow starts.", "15 n is now 11.", "15 grow is finished and gives back None.",
    "11 This line ran. Nothing shown here changed.", "12 n inside the function is gone.", "12 merge is finished and gives back None.",
  ]);
  // Only what the test itself makes is left out, not a name that it reads.
  const made = record("def f():\n    global count\n    count = 1\n", "f(); assert count == 1");
  expect(story(made)).toContain("3 count is now 1.");
});

test("a generator or coroutine that is closed without running a line has no step for it", () => {
  const walk = "def walk(xs):\n    if xs:\n        yield xs[0]\n        yield from walk(xs[1:])\ndef f():\n    n = 0\n    for x in walk([1, 2]):\n        n += 1\n        if n == 2:\n            break\n";
  expect(story(record(walk, "f()")).slice(-3)).toEqual(["9 The condition is true.", "10 The loop ends here.", "10 f is finished and gives back None."]);
  const waiting = "class Later:\n    def __await__(self):\n        yield 1\nasync def f():\n    await Later()\n";
  expect(story(record(waiting, "c = f(); c.send(None); c.close()")).join()).not.toMatch(/last lines|This line ran/);
});

test("comparing big values that share their parts takes little time", () => {
  const started = performance.now();
  const shared = record("def f():\n    a = list(range(20_000))\n    b = [a] * 190\n    b[100] = 0\n    a[9_000] = 0\n    return 1\n", "f()");
  expect(story(shared).at(-1)).toBe("6 f gives back 1.");
  const doubled = record("def f():\n    x = [1]\n    for i in range(60):\n        x = [x, x]\n    big = 'a' * 1_000_000\n    many = [big] * 20_000\n    many[500] = 'b'\n    apart = [list(range(20_000)) for i in range(60)]\n    for i in range(100):\n        apart[i % 60][0] += 1\n", "f()");
  expect(doubled.isCut).toBe(false);
  expect(performance.now() - started).toBeLessThan(8_000);
  expect(story(record("def f():\n    a = [[1000] * 100]\n    a[0] = a[0][:]\n    s = {(i, i) for i in range(50)}\n    s = set(list(s)[::-1])\n", "f()"))).toContain("3 This line ran. Nothing shown here changed.");
});

test("a class with a class of its own runs no code while it is shown", () => {
  const code = `class Meta(type):
    def __eq__(self, other):
        print('eq')
        return True
    def __hash__(self):
        print('hash')
        return 1
class Box(metaclass=Meta):
    def __init__(self):
        self.x = 1
class Oops(Exception, metaclass=Meta):
    @property
    def __class__(self):
        print('class')
        return int
def f():
    a = [Box(), {1: Box}]
    b = Box()
    raise Oops('no')
`;
  const { steps } = record(code, "f()");
  expect(steps.map(({ printed }) => printed).join("")).toBe("");
  expect(steps.slice(-1).map(sayStep)).toEqual(["This line stops with Oops: no."]);
});

test("a condition is told right when only a type hint follows it", () => {
  expect(story(record("def f(n):\n    if n: x: int\n    return n\n", "f(1)"))[1]).toBe("2 The condition is true.");
});

test("a long message is told up to where the tests cut it too", () => {
  const step = record("def f():\n    raise ValueError('ab ' * 100)\n", "f()").steps.at(-1);
  expect(step && longerValue(step)).toBe(`ValueError: ${"ab ".repeat(100)}`);
});

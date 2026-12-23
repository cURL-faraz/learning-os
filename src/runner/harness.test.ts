import { readFile } from "node:fs/promises";
import { loadPyodide, type PyodideAPI } from "pyodide";
import { beforeAll, expect, test } from "vitest";
import { collect, type RunReport } from "./events";

// The real Python code of the sandbox, in the real Python, without a browser. What needs a browser
// (isolation, stopping, memory) is tested in e2e/exercise.spec.ts.

let python: PyodideAPI;
beforeAll(async () => {
  python = await loadPyodide();
});

/** Every line the harness sends for one run. */
async function send(code: string, ...tests: string[]): Promise<string[]> {
  const lines: string[] = [];
  python.runPython(await readFile("src/runner/sandbox/harness.py", "utf8"));
  const start = python.runPython("run") as (code: string, tests: string, send: (line: string) => void) => void;
  start(code, JSON.stringify(tests), (line) => {
    lines.push(line);
  });
  return lines;
}

async function run(code: string, ...tests: string[]): Promise<RunReport> {
  const report = collect(tests.length);
  for (const line of await send(code, ...tests)) report.add(line);
  return report.current;
}

const double = "def double(n):\n    result = n * 2\n    return result\n";

test("a test that holds passes", async () => {
  const { tests, problem, isDone } = await run(double, "assert double(2) == 4");
  expect(tests).toEqual([{ passed: true, message: null, line: null, detail: null }]);
  expect(problem).toBeNull();
  expect(isDone).toBe(true);
});

test("a failed test gives the author's message and the line the learner's function returned from", async () => {
  const code = "def sign(n):\n    if n > 0:\n        return 1\n    return 0\n";
  const { tests } = await run(
    code,
    `got = sign(-1)\nassert got == -1, f"Expected -1, but got {got}"`,
    `assert sign(5) == -1, "no"`,
  );
  expect(tests[0]).toMatchObject({ passed: false, message: "Expected -1, but got 0", line: { number: 4, is: "returned" } });
  expect(tests[1]).toMatchObject({ line: { number: 3, is: "returned" } });
});

test("a failed test without a message shows what should have been true", async () => {
  const { tests } = await run(double, "x = 1\nassert (\n    double(x) == 3\n)");
  expect(tests[0]?.message).toBe("This should be true, but is not: double(x) == 3");
});

test("an error in the learner's code names the learner's line, not the test's", async () => {
  const code = "def outer(n):\n    return inner(n)\n\ndef inner(n):\n    return n + reslt\n";
  const { tests } = await run(code, "\n\n\nouter(1)");
  expect(tests[0]).toMatchObject({
    passed: false,
    message: "NameError: name 'reslt' is not defined",
    line: { number: 5, is: "failed" },
  });
  expect(tests[0]?.detail).toContain('File "your code", line 5, in inner\n    return n + reslt');
  expect(tests[0]?.detail).not.toContain("harness");
});

test("a missing function is said in plain words", async () => {
  const { tests } = await run("x = 1", "double(2)");
  expect(tests[0]).toMatchObject({ message: "The test needs “double”, but your code does not define it.", line: null });
});

test("a syntax error stops before the tests and names the line", async () => {
  const { problem, tests, isDone } = await run("def f():\n    return (1\n\nx = 2", "f()");
  expect(problem).toMatchObject({ message: "SyntaxError: '(' was never closed", line: { number: 2, is: "failed" } });
  expect(tests).toEqual([null]);
  expect(isDone).toBe(true);
});

test("code that fails while it is loaded names the line", async () => {
  const { problem } = await run("x = 1\ny = x / 0\n", "pass");
  expect(problem).toMatchObject({ message: "ZeroDivisionError: division by zero", line: { number: 2, is: "failed" } });
});

test.each([
  ["def f():\n    return f()", /keeps calling itself/],
  ["def f():\n    exit()", /exit\(\)/],
  ["def f():\n    return input('Name? ')", /input\(\) does not work here/],
  ["def f():\n    raise KeyboardInterrupt", /KeyboardInterrupt/],
  ["class Odd(Exception):\n    def __str__(self):\n        raise ValueError\n\ndef f():\n    raise Odd", /Odd/],
])("%j is reported in words and the next test still runs", async (code, message) => {
  const { tests } = await run(code, "f()", "assert True");
  expect(tests[0]?.passed).toBe(false);
  expect(tests[0]?.message).toMatch(message);
  expect(tests[0]?.line).not.toBeNull();
  expect(tests[1]?.passed).toBe(true);
});

test("what the code prints comes back in order, errors included", async () => {
  const code = "import sys\nprint('one')\ndef f():\n    print('two', end='')\n    print('three', file=sys.stderr)\n";
  expect((await run(code, "f()")).output).toBe("one\ntwothree\n");
});

test("huge output is cut, and the tests still finish", async () => {
  const report = await run("def f():\n    for i in range(200_000):\n        print('line', i)\n    print('x' * 5_000_000)", "f()");
  expect(report.output.length).toBeLessThanOrEqual(20_000);
  expect(report.output).toMatch(/^line 0\nline 1\n/);
  expect(report.isOutputCut).toBe(true);
  expect(report.tests[0]?.passed).toBe(true);
});

test.each([
  ["long Persian text", "print('سلام ' * 5000)", "سلام سلام"],
  ["many short Persian lines", "for i in range(5000):\n    print('سلام')", "سلام\nسلام"],
  ["emoji", "print('🎉' * 6000)", "🎉🎉"],
  ["control characters", "print('\\x01' * 50_000)", "\u0001\u0001"],
  ["half characters", "print('a\\ud83d' + 'b' + '\\ud83d\\ude00' + '\\udc00' * 30_000)", "a\ufffdb😀\ufffd"],
  ["many flushed lines", "for i in range(5000):\n    print(i, flush=True)", "0\n1\n"],
])("printing %s stays below the frame's limits", async (_name, code, start) => {
  const frame = await readFile("src/runner/sandbox/frame.js", "utf8");
  expect(frame).toContain("LINE_LIMIT = 64 * 1024;");
  expect(frame).toContain("LINES_LIMIT = 2_000;");
  // The same text also comes back as an error.
  const lines = await send(code, `raise ValueError(${JSON.stringify("\u0001سلام🎉".repeat(5000))})`);
  expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(64 * 1024);
  expect(lines.length).toBeLessThan(1_000);
  const report = collect(1);
  for (const line of lines) report.add(line);
  expect(report.current.output.startsWith(start)).toBe(true);
  expect(report.current).toMatchObject({ isDone: true, tests: [{ passed: false }] });
});

test("a huge message and a long traceback are cut", async () => {
  const code = "def a(n):\n    return b(n)\ndef b(n):\n    return a(n)\n";
  const { tests } = await run(code, "assert False, 'x' * 1_000_000", "a(1)");
  expect(tests[0]?.message?.length).toBeLessThan(700);
  expect(tests[1]?.detail?.length).toBeLessThan(5000);
});

test("one test's variables do not reach the next", async () => {
  const { tests } = await run(double, "double = None", "assert double(1) == 2");
  expect(tests.map((result) => result?.passed)).toEqual([true, true]);
});

test("a test sees what the learner's function changed, and the next test starts afresh", async () => {
  const code = "count = 0\ndef hit():\n    global count\n    count += 1\n";
  const { tests } = await run(code, "hit()\nassert count == 1", "hit()\nassert count == 1\nextra = 1\ndel hit", "hit()\nassert count == 1\nextra");
  expect(tests.map((result) => result?.passed)).toEqual([true, true, false]);
  expect(tests[2]?.message).toContain("“extra”");
});

const forgotten = "def total(items):\n    result = sum(items)\n";
test.each([
  "len(total([1]))",
  "total([1])[0]",
  "assert total([1]) > 0",
  "sorted(total([1]))",
  "total([1]).upper()",
  "got = total([1])\ngot + 1",
])("%j without a return says so, with the line", async (source) => {
  const { tests } = await run(forgotten, source);
  expect(tests[0]).toMatchObject({
    message: "Your function gave back None. Did you forget return?",
    line: { number: 2, is: "returned" },
  });
  expect(tests[0]?.detail).toContain("NoneType");
});

test("a check of a value that is None keeps the test's own words", async () => {
  const { tests } = await run(forgotten, "assert total([1]) == 1", `got = total([1])\nassert got == 1, f"Expected 1, but got {got}"`);
  const question = "\nYour function gave back None. Did you forget return?";
  expect(tests.map((result) => result?.message)).toEqual([
    `This should be true, but is not: total([1]) == 1${question}`,
    `Expected 1, but got None${question}`,
  ]);
});

test("an error in the test after a wrong value names the line that returned it", async () => {
  const { tests } = await run(double, "double(1).upper()");
  expect(tests[0]).toMatchObject({
    message: "AttributeError: 'int' object has no attribute 'upper'",
    line: { number: 3, is: "returned" },
  });
});

test.each([
  ["a function that only changes its list", "def add(items):\n    items.append(2)\n", "items = [1]\nadd(items)\nassert items == [1, 3]"],
  ["a method", "class Box:\n    def fill(self):\n        self.n = 1\n", "box = Box()\nbox.fill()\nassert box.n == 2"],
  ["a generator", "def evens(n):\n    for i in range(n):\n        yield i\n", "assert list(evens(2)) == [0]"],
])("%s is not asked about a forgotten return", async (_name, code, source) => {
  const { tests } = await run(code, source);
  expect(tests[0]?.message).toMatch(/^This should be true, but is not: [^\n]*$/);
});

test("an error message of several lines is shown whole", async () => {
  const { tests } = await run("def f():\n    raise ValueError('first\\nsecond')", "f()", "assert False, 'one\\ntwo'");
  expect(tests.map((result) => result?.message)).toEqual(["ValueError: first\nsecond", "one\ntwo"]);
});

test.each([
  ["sum = 0\ndef f():\n    return sum([1])", "f()", 3],
  ["def f():\n    list = [1]\n    return len(list) + len(list(range(3)))", "f()", 3],
  ["max = 3", "max([1])", null],
])("%j says which built-in name was replaced", async (code, source, line) => {
  const { tests } = await run(code, source);
  const name = /sum|list|max/.exec(code)?.[0] ?? "";
  expect(tests[0]?.message).toBe(`You gave the name “${name}” to a value, so Python’s own ${name}() is hidden. Choose another name for your value.`);
  expect(tests[0]?.line?.number ?? null).toBe(line);
});

test("calling a value that hides nothing keeps Python's message", async () => {
  const { tests } = await run("sum = 0\ndef f():\n    x = 1\n    return x(2)", "f()");
  expect(tests[0]?.message).toBe("TypeError: 'int' object is not callable");
});

// These tests enter Python in the way that cannot pause, as the worker does in such a browser.
test("asyncio.run says when the browser cannot wait", async () => {
  const code = "import asyncio\nasync def later():\n    await asyncio.sleep(0)\n    return 1\ndef f():\n    return asyncio.run(later())\n";
  const { tests } = await run(code, "assert f() == 1");
  expect(tests[0]).toMatchObject({
    message: "This browser cannot pause Python, so asyncio.run() does not work here. Try the newest Chrome or Edge.",
    line: { number: 6, is: "failed" },
  });
});

test("lines that are not events are ignored, whatever the sandbox sends", () => {
  const report = collect(1);
  for (const line of [
    "", "null", "{", "[]", `{"kind":"passed"}`, `{"kind":"result","test":9,"passed":true}`, `{"kind":"result","test":-1,"passed":true}`,
    `{"kind":"result","test":0,"passed":"yes"}`, `{"kind":"output","text":5}`, `{"kind":"result","test":0,"passed":false,"message":{"a":1}}`,
  ]) report.add(line);
  report.add(JSON.stringify({ kind: "output", text: "x".repeat(50_000), isCut: false }));
  expect(report.current).toMatchObject({ tests: [null], problem: null, isDone: false });
  expect(report.current.output).toHaveLength(20_000);
});

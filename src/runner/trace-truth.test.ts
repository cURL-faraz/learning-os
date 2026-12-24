import { readFileSync } from "node:fs";
import { loadPyodide, type PyodideAPI } from "pyodide";
import { beforeAll, expect, test } from "vitest";
import { collectTrace, type TraceStep } from "./trace";

// The story of a trace against an independent record: the same program, with a call to a log written
// between its lines, run by the same Python without the tracer. Both must tell the same.

const RECORDER = String.raw`
import ast, io, json, sys

class Logged(ast.NodeTransformer):
    def call(self, node, kind, value=None):
        args = [ast.Constant(kind), ast.Constant(node.pattern.lineno if isinstance(node, ast.match_case) else node.lineno)]
        call = ast.Call(ast.Name("log__", ast.Load()), args + ([value] if value else []), [])
        return ast.fix_missing_locations(ast.copy_location(call, getattr(node, "pattern", node)))
    def said(self, node, kind):
        return ast.copy_location(ast.Expr(self.call(node, kind)), getattr(node, "pattern", node))
    def block(self, nodes, is_function=False):
        after = []
        for node in nodes:
            seen = self.visit(node)
            jumps = isinstance(node, (ast.Break, ast.Continue))
            after += [self.said(node, "did"), seen] if jumps else [seen]
            is_text = is_function and not after[1:] and isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
            simple = (ast.Assign, ast.AugAssign, ast.AnnAssign, ast.Expr, ast.Delete, ast.Pass, ast.Import, ast.ImportFrom, ast.Assert, ast.FunctionDef, ast.ClassDef)
            is_bare = isinstance(node, ast.AnnAssign) and not node.value
            if isinstance(node, simple) and not is_text and not is_bare and not isinstance(getattr(node, "value", None) if isinstance(node, ast.Expr) else None, (ast.Yield, ast.YieldFrom)):
                after.append(self.said(node, "did"))
        return after
    def visit(self, node):
        for name, inner in ast.iter_fields(node):
            if isinstance(node, ast.ClassDef) and name == "body":
                node.body = [self.visit(n) if isinstance(n, ast.FunctionDef) else n for n in inner]
            elif isinstance(inner, list) and inner and isinstance(inner[0], ast.stmt):
                setattr(node, name, self.block(inner, isinstance(node, ast.FunctionDef)))
            elif isinstance(inner, list):
                setattr(node, name, [self.visit(n) if isinstance(n, ast.AST) else n for n in inner])
            elif isinstance(inner, ast.AST) and not isinstance(inner, ast.expr):
                self.visit(inner)
        if isinstance(node, (ast.If, ast.While)):
            node.test = self.call(node, "condition", node.test)
        elif isinstance(node, ast.For):
            node.body.insert(0, self.said(node, "round"))
            node.orelse.insert(0, self.said(node, "over"))
        elif isinstance(node, ast.ExceptHandler):
            node.body.insert(0, self.said(node, "caught"))
        elif isinstance(node, ast.match_case):
            node.body.insert(0, self.said(node, "fits"))
        elif isinstance(node, ast.Return):
            node.value = self.call(node, "return", node.value or ast.Constant(None))
        return node

def is_plain(value):
    if type(value) in (list, tuple, set):
        return all(map(is_plain, value))
    if type(value) is dict:
        return all(is_plain(k) and is_plain(v) for k, v in value.items())
    return type(value) in (int, float, str, bool, type(None))

def record_truth(code, call):
    log, frames, heard = [], [], io.StringIO()
    def write(kind, line, value=None):
        frame = sys._getframe(1)
        if frame.f_code.co_name != "<module>":
            if frame not in frames:
                frames.append(frame)
            values = {k: repr(v) for k, v in frame.f_locals.items() if is_plain(v) and len(repr(v)) < 150}
            text = str(bool(value)) if kind == "condition" else repr(value) if is_plain(value) else None
            log.append({"kind": kind, "line": line, "frame": frames.index(frame), "values": values, "value": text})
        return value
    tree = ast.fix_missing_locations(Logged().visit(ast.parse(code)))
    names = {"__name__": "__main__", "log__": write}
    before, sys.stdout = sys.stdout, heard
    try:
        exec(compile(tree, "copy", "exec"), names)
        log.clear()
        heard.truncate(0), heard.seek(0)
        exec(call, names)
    except Exception as error:
        log.append({"kind": "error", "line": 0, "frame": 0, "values": {}, "value": type(error).__name__})
    finally:
        sys.stdout = before
    return json.dumps({"log": log, "printed": heard.getvalue()})
`;

interface Truth {
  log: { kind: "did" | "condition" | "round" | "over" | "caught" | "fits" | "return" | "error"; line: number; frame: number; values: Record<string, string>; value: string | null }[];
  printed: string;
}

let python: PyodideAPI;
beforeAll(async () => {
  python = await loadPyodide();
  python.runPython(["harness.py", "tracer.py"].map((name) => readFileSync(`src/runner/sandbox/${name}`, "utf8")).join(""));
  python.runPython(RECORDER);
});

/** What a step claims, in the words of the log. Null if the log has no word for it. */
function claimOf({ what, note, value, lines, in: name }: TraceStep): string | null {
  if (name.startsWith("<")) return null;
  if (what === "return") return `return ${value ?? ""}`;
  if (what !== "line") return null;
  if (note === "true" || note === "false") return `${lines[0]} condition ${note === "true" ? "True" : "False"}`;
  if (note === "round" || note === "over" || note === "caught" || note === "fits") return `${lines[0]} ${note}`;
  return note === "not caught" || note === "does not fit" || note === "before return" ? null : `${lines[0]} did`;
}

function compare(code: string, call: string) {
  const collected = collectTrace();
  const names = { trace: python.runPython("trace") as (...args: unknown[]) => void, truth: python.runPython("record_truth") as (...args: unknown[]) => string };
  names.trace(code, call, (line: string) => { collected.add(line); });
  const truth = JSON.parse(names.truth(code, call)) as Truth;
  const { steps, isCut } = collected.trace;
  expect(isCut).toBe(false);
  expect(steps.map(({ printed }) => printed).join("")).toBe(truth.printed);

  const seen = new Map<number, Record<string, string>>();
  let at = 0;
  /** Returns that wait for a finally. The log has them before it, the trace after it. */
  let waiting = 0;
  for (const event of truth.log) {
    if (event.kind === "error") {
      expect(steps.at(-1)?.what).toMatch(/error|again|arrives|leaves/);
      continue;
    }
    // An own object's text is not compared.
    const expected = event.kind === "return" ? `return ${event.value ?? ""}` : `${event.line} ${event.kind}${event.kind === "condition" ? ` ${event.value ?? ""}` : ""}`;
    const fits = (step: TraceStep) => step.note === "before return" ? event.kind === "return" && step.lines[0] === event.line : (event.value === null && event.kind === "return" ? step.what === "return" : claimOf(step) === expected);
    let step = steps[at];
    // Between two events only steps that the log does not know, and the rounds of a comprehension on this line.
    while (step && !(fits(step) && !isRoundOfComprehension(steps, at, event))) {
      const isLate = step.what === "return" && waiting-- > 0;
      expect(isLate || claimOf(step) === null || claimOf(step) === `${event.line} did` || isComprehensionStep(step), `step "${claimOf(step) ?? ""}" where the program did "${expected}"`).toBe(true);
      step = steps[++at];
    }
    if (!step) throw new Error(`The trace never says "${expected}".`);
    at++;
    if (step.note === "before return") waiting++;
    const before = seen.get(event.frame) ?? {};
    for (const { name, value, change, isOutside } of step.variables) {
      const real = event.values[name];
      if (real === undefined || isOutside) continue;
      expect(`${name} = ${value}`, expected).toBe(`${name} = ${real}`);
      const old = before[name];
      if (old !== undefined && old === real) expect(change, `${name} at "${expected}"`).toBeNull();
      if (old !== undefined && old !== real) expect(change, `${name} at "${expected}"`).toBe("changed");
    }
    seen.set(event.frame, event.values);
  }
  for (const step of steps.slice(at)) expect(claimOf(step) === null || step.what === "return" && waiting-- > 0, "after the end").toBe(true);
}
const isComprehensionStep = (step: TraceStep) => step.what === "line" && step.note === null;
/** Its variable is not one that the program holds after the line. */
const isRoundOfComprehension = (steps: readonly TraceStep[], at: number, event: Truth["log"][number]) =>
  steps[at]?.what === "line" && steps[at].note === null && steps[at].variables.some(({ name, isOutside }) => !isOutside && name.startsWith("each") && !(name in event.values));

// Small programs of the kind learners write. A name that starts with "each" belongs to a comprehension.
const programs: Record<string, [code: string, call: string]> = {
  "a header over several lines": [`def f(items, pair):
    i = 0
    out = []
    while (
        i
        < len(items)
    ):
        if (i + 1 < len(items)
                and (items[i], items[i + 1]) == pair):
            out.append(items[i] + items[i + 1])
            i += 2
        else:
            out.append(items[i])
            i += 1
    for a, b in zip(
        out,
        out[1:],
    ):
        i = a + b
    return out
`, "f(['a', 'b', 'c', 'a', 'b'], ('a', 'b'))"],
  "comprehensions in headers": [`def f(xs):
    if all([each == 1 for each in xs]):
        xs = [2]
    while sum([each for each in xs]) > 2:
        xs.pop()
    for x in [each * 2 for each in xs]:
        xs = xs + [x]
    return {each: 1 for each in xs}
`, "f([1, 2, 3])"],
  "everything on one line": [`def f(n):
    if n == 0: return 1
    if n > 1: n += 1
    if n > 9: n = 0
    for x in range(3): n += x
    for x in range(3):
        if x == 1: continue
        if x == 2: break
    while n > 0: n -= 3
    a = 1; b = 2; a = a + b
    try: int("x")
    except ValueError: pass
    return a
`, "f(0); f(3)"],
  "empty bodies": [`def f(xs):
    for x in xs:
        pass
    if xs: pass
    else: pass
    if not xs:
        pass
    elif len(xs) == 2:
        pass
    for x in xs: pass
`, "f([1, 2])"],
  "if and elif and else": [`def grade(p):
    if p >= 90:
        g = 'A'
    elif p >= 80:
        g = 'B'
    else:
        g = 'C'
    return g
`, "[grade(95), grade(85), grade(5)]"],
  "nested loops with break, continue and else": [`def primes(n):
    found = []
    for a in range(2, n):
        for b in range(2, a):
            if a % b == 0:
                break
        else:
            found.append(a)
            continue
        found = found
    return found
`, "primes(9)"],
  "while with else and break": [`def f(n):
    while n > 0:
        n -= 1
        if n == 5:
            break
    else:
        n = -1
    while True:
        n += 1
        if n > 6:
            break
    return n
`, "f(3); f(8)"],
  "recursion": [`def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)
`, "fib(5)"],
  "bubble sort": [`def sort(xs):
    n = len(xs)
    for i in range(n):
        swapped = False
        for j in range(n - i - 1):
            if xs[j] > xs[j + 1]:
                xs[j], xs[j + 1] = xs[j + 1], xs[j]
                swapped = True
        if not swapped:
            break
    return xs
`, "sort([3, 1, 2])"],
  "binary search": [`def find(xs, x):
    low, high = 0, len(xs) - 1
    while low <= high:
        mid = (low + high) // 2
        if xs[mid] == x:
            return mid
        if xs[mid] < x:
            low = mid + 1
        else:
            high = mid - 1
    return None
`, "find([1, 3, 5, 7, 9], 7); find([1], 2)"],
  "counting words": [`def count(text):
    counts = {}
    for word in text.split():
        counts[word] = counts.get(word, 0) + 1
    best = max(counts, key=lambda w: counts[w])
    return best, counts
`, "count('a b a')"],
  "errors that are caught, raised again and pass a finally": [`def read(text):
    try:
        n = int(text)
    except TypeError:
        n = 0
    except ValueError as error:
        n = -1
        raise
    else:
        n += 1
    finally:
        done = True
    return n
def f():
    try:
        read('x')
    except (ValueError, KeyError):
        a = 1
    return read('4')
`, "f()"],
  "an error nobody catches": [`def f(x):
    try:
        y = 1 // x
    finally:
        z = 1
        if z: z = 2
    return y
`, "f(0)"],
  "return through finally and with": [`import io
def f():
    for x in [1, 2]:
        try:
            if x == 2:
                return x * 2
            continue
        finally:
            print('done', x)
def g():
    with io.StringIO('abc') as file:
        return file.read()
def h():
    try:
        return 1
    finally:
        return 2
`, "f(); g(); h()"],
  "generators": [`def count(n):
    while n > 0:
        got = yield n
        n -= 1
def both(n):
    yield from count(n)
    yield 0
def f():
    total = 0
    for x in both(3):
        total += x
    return total + sum(x * x for x in count(2))
`, "f()"],
  "a generator left early": [`def g():
    try:
        yield 1
        yield 2
    finally:
        print('bye')
def f():
    early = g()
    x = next(early)
    early.close()
    y = next(g())
    return x + y
`, "f()"],
  "classes": [`class Stack:
    made = 0
    def __init__(self):
        self.items = []
        Stack.made += 1
    def push(self, x):
        self.items.append(x)
        return self
    def pop(self): return self.items.pop()
    @property
    def size(self):
        return len(self.items)
    @staticmethod
    def of(*xs):
        s = Stack()
        for x in xs:
            s.push(x)
        return s
def f():
    s = Stack.of(1, 2)
    a = s.pop()
    b = s.size
    return a, b
`, "f()"],
  "closures and decorators": [`def twice(fn):
    def run(*args, **more):
        a = fn(*args, **more)
        b = fn(*args, **more)
        return a, b
    return run
@twice
def add(a, b=1):
    c = a + b
    return c
def counter():
    n = 0
    def up():
        nonlocal n
        n += 1
        return n
    up()
    return up()
`, "add(1, b=2); counter()"],
  "match": [`def f(p):
    match p:
        case (a, b) if a > b:
            r = 'down'
        case (a, b):
            r = 'up'
        case {'x': x}: r = x
        case str(): return 'text'
        case _:
            r = None
    return r
`, "[f((2, 1)), f((1, 2)), f({'x': 3}), f('s'), f(1)]"],
  "walrus, conditional values and chains": [`def f(xs):
    if (n := len(xs)) > 1 and xs[0] < xs[1] < 9 or n == 0:
        y = 'yes' if n else 'no'
    while (last := xs.pop()) != 1:
        n -= 1
    a = b = n
    return a, b, last
`, "f([1, 2, 3])"],
  "changes in place through another name": [`def add(box, x):
    box.append(x)
def f():
    rows = [[0] * 2] * 2
    rows[0][1] = 5
    same = rows[1]
    add(same, 7)
    del rows[0]
    same += [1]
    same = same + [2]
    return rows
`, "f()"],
  "the same value again": [`def f(xs):
    has = True
    for x in xs:
        has = True
        a, b = 1, 1
    return has
`, "f([1, 1])"],
  "strings and slices": [`def is_palindrome(s):
    s = ''.join(each for each in s.lower() if each.isalpha())
    left, right = 0, len(s) - 1
    while left < right:
        if s[left] != s[right]: return False
        left += 1; right -= 1
    return True
`, "is_palindrome('Otto!'); is_palindrome('ab')"],
  "the same names outside and inside": [`
n = 10
xs = [9]
total = 1
def add(xs, n):
    global total
    n = n
    total = total
    for x in xs:
        total += x
        n -= 1
    other()
    return n
def other():
    global n
    n += 1
    xs.append(n)
def f():
    n = add([1, 2], 3)
    xs = n
    del n
    return xs
`.trimStart(), "f()"],
  "nested comprehensions": [`def f(n):
    grid = [[each * each2 for each in range(n)] for each2 in range(n)]
    flat = [each for eachrow in grid for each in eachrow if each]
    pairs = {(each, len(flat)) for each in flat}
    return flat, len(pairs)
`, "f(3)"],
  "printing": [`def f(n):
    print()
    print('a', n)
    print('x', end='')
    for i in range(n): print(i)
    if n: print('one\\ntwo')
`, "f(2)"],
  "matrix and tuples": [`def transpose(rows):
    out = []
    for i, row in enumerate(rows):
        for j, x in enumerate(row):
            if i == 0:
                out.append([])
            out[j].append(x)
    return [tuple(each) for each in out]
`, "transpose([[1, 2], [3, 4]])"],
  "loops that never go round": [`def f():
    for x in []:
        y = 1
    while False or None:
        y = 2
    for x in ():
        pass
    else:
        y = 3
    if []: y = 4
    return y
`, "f()"],
  "a loop inside try with break and finally": [`def f():
    n = 0
    while n < 5:
        try:
            n += 1
            if n == 2: continue
            if n == 4: break
            [][n]
        except IndexError: n += 0
        finally: print(n)
    return n
`, "f()"],
  "a suppressed error in with": [`import contextlib
def f():
    x = 0
    with contextlib.suppress(ValueError):
        x = 1
        int('q')
        x = 2
    return x
`, "f()"],
  "while with an iterator": [`def f(xs):
    it = iter(xs)
    total = 0
    while True:
        try:
            total += next(it)
        except StopIteration:
            break
    return total
`, "f([1, 2])"],
  "asserts, delete and type hints": [`def f(x: int) -> int:
    'Has a text at its start.'
    y: int = x
    z: str
    assert y == x, 'no'
    del x
    ...
    'just a text'
    return y
`, "f(1)"],
  "statements over several lines": [`def f(a):
    total = (
        a
        + g(
            a,
        )
    )
    names = {
        'x': total,
        'y': [
            each
            for each in range(2)
        ],
    }
    return dict(
        names,
        z=1,
    )
def g(a): return a + 1
`, "f(1)"],
  "if at the end of a loop": [`def f(xs):
    odd = 0
    for x in xs:
        if x % 2: odd += 1
    for x in xs:
        if x % 2:
            odd += 1
        else:
            if x > 2:
                odd = 0
    return odd
`, "f([1, 2, 3, 4])"],
  "a library calls back": [`import functools
@functools.lru_cache
def fib(n): return n if n < 2 else fib(n - 1) + fib(n - 2)
def compare(a, b):
    if a < b: return -1
    return 1
def f():
    xs = sorted([3, 1, 2], key=functools.cmp_to_key(compare))
    ys = list(map(lambda x: x + 1, xs))
    return ys, fib(4)
`, "f()"],
  "inheritance and own errors": [`class TooFull(Exception):
    pass
class Box:
    size = 1
    def __init__(self, *items, name='box'):
        self.items = list(items)
        self.name = name
    def add(self, item):
        if len(self.items) >= self.size:
            raise TooFull(f'{self.name} is full')
        self.items.append(item)
        return len(self.items)
class Big(Box):
    size = 3
    def __init__(self, *items):
        super().__init__(*items, name='big')
        self.extra = True
def f():
    count = 0
    for box in (Box(), Big(1)):
        try:
            for i in range(9):
                count = box.add(i)
        except TooFull as error:
            text = str(error)
            continue
    return count, text
`, "f()"],
  "global names and early returns": [`total = 0
seen = []
def add(n):
    global total
    if n in seen:
        return
    seen.append(n)
    total += n
    return total
def f():
    for n in (1, 2, 1):
        got = add(n)
    return got, total
`, "f()"],
  "errors inside errors": [`def f():
    n = 0
    try:
        try:
            n = 1
            {}['a']
        except KeyError as e:
            n = 2
            raise ValueError('b') from e
        finally:
            n += 1
    except (TypeError, ValueError):
        n += 10
        try:
            n.x
        except AttributeError: n += 1
    return n
`, "f()"],
  "a queue and a graph": [`from collections import deque
def walk(graph, start):
    queue, seen = deque([start]), {start}
    order = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for near in graph.get(node, []):
            if near in seen: continue
            seen.add(near)
            queue.append(near)
    return order
`, "walk({'a': ['b', 'c'], 'b': ['d'], 'c': ['d']}, 'a')"],
  "backtracking": [`def subsets(xs):
    out = []
    def go(at, chosen):
        if at == len(xs):
            out.append(chosen[:])
            return
        chosen.append(xs[at])
        go(at + 1, chosen)
        chosen.pop()
        go(at + 1, chosen)
    go(0, [])
    return out
`, "subsets([1, 2])"],
  "data classes and enumerations": [`from dataclasses import dataclass, field
from enum import Enum
class Hue(Enum):
    RED = 1
    BLUE = 2
@dataclass
class Point:
    x: int
    tags: list = field(default_factory=list)
    def moved(self, by):
        return Point(self.x + by, self.tags)
def f():
    p = Point(1).moved(2)
    p.tags.append('a')
    hue = Hue.RED if p.x > 2 else Hue.BLUE
    if hue is Hue.RED and p == Point(3, ['a']):
        n = hue.value
    return n
`, "f()"],
};

test.each(Object.entries(programs))("%s", (_name, [code, call]) => {
  compare(code, call);
});

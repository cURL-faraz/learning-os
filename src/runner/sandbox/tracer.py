

# Records one run of the learner's code, line by line, for the step-through.
#
# scripts/runner-frame.ts puts this file behind harness.py: both are one program, and
# src/runner/trace.ts reads the lines. A value is written down as text at once, so going back shows
# what it was then. No code of the learner runs for that, so no __repr__ is called: it could fail,
# be slow or change the run. What a step says must be true: where the recorder does not know, it says
# less.

import collections
import datetime
import decimal
import dis
import enum
import fractions
import itertools
import marshal
import pathlib
import types
import uuid

STEP_LIMIT = 1_000
# A loop can go round without a step to show.
EVENT_LIMIT = 20_000
# In a deep recursion the middle is left out from here on, so that the end is there: mostly its error.
SKIP_FROM = 900
DEEP = 50
# Python stops the learner's calls at its usual depth. The recorder needs some more for itself.
ROOM = 200
VARIABLE_LIMIT = 30
STACK_LIMIT = 8
VALUE_LIMIT = 200
NAME_LIMIT = 60
PRINTED_LIMIT = 1_000
BATCH_LIMIT = 20_000
# Before a name of a comprehension that hides one of the function. No name starts like this.
INNER = "in "
# How much of one value is looked at: items of one collection, levels, and parts in all.
ITEMS_LIMIT = 20
DEPTH_LIMIT = 6
PARTS_LIMIT = 300
# How much is compared to know whether a value changed, and for how many seconds in all with this limit.
COMPARED_WORK = 100_000
COMPARED_SECONDS = 2.0

# By id, because comparing a class with another can run code of the learner.
PLAIN = {id(kind) for kind in (
    float, complex, type(None), type(...), type(NotImplemented), range, decimal.Decimal, fractions.Fraction,
    datetime.date, datetime.datetime, datetime.time, datetime.timedelta, pathlib.PosixPath, pathlib.PurePosixPath, uuid.UUID,
)}
ATOMS = {id(kind) for kind in (int, float, complex, bool, type(None), str, bytes)}
SEQUENCES = {list: "[]", tuple: "()", set: "{}", frozenset: "{}", collections.deque: "[]"}
VIEWS = {id(kind) for kind in (type({}.keys()), type({}.values()), type({}.items()))}
FUNCTIONS = (types.FunctionType, types.BuiltinFunctionType, types.MethodType)
WAITING = {types.GeneratorType: "generator", types.CoroutineType: "coroutine", types.AsyncGeneratorType: "generator"}
name_of_type = type.__dict__["__name__"].__get__
types_above = type.__dict__["__mro__"].__get__


def fields_of(value):
    """What an object holds, read without any code of its class."""
    fields = {}
    for above in types_above(type(value)):
        for name, member in type.__dict__["__dict__"].__get__(above).items():
            try:
                if name == "__dict__" and type(member) is types.GetSetDescriptorType:
                    fields = {**member.__get__(value), **fields}
                elif type(member) is types.MemberDescriptorType and above.__module__ != "builtins":
                    fields.setdefault(name, member.__get__(value))
            except AttributeError:
                pass  # A slot that is still empty.
    return fields


class Digest:
    """Tells whether a value is the same as before, also where its text leaves something out."""

    seconds = 0.0

    def __init__(self, value):
        # Without this, nothing may be said about what is not in the text.
        self.is_sure = True
        started = time.monotonic()
        is_slow = Digest.seconds > COMPARED_SECONDS
        self.work = COMPARED_WORK // 100 if is_slow else COMPARED_WORK
        # What is inside a value more than once is looked at once.
        self.known = {}
        try:
            self.mark = self.of(value)
        except Exception:
            self.is_sure = False
        if not self.is_sure:
            self.mark = None
        Digest.seconds += time.monotonic() - started

    def spend(self, work):
        """Before the work is done, so that no value can take long."""
        self.work -= work
        if self.work < 0:
            raise OverflowError

    def of(self, value):
        self.spend(20)
        kind = type(value)
        if id(kind) in ATOMS:
            if kind is str or kind is bytes:
                # Python keeps the hash of a text, so this is fast the next time.
                return hash((name_of_type(kind), len(value), hash(value)))
            self.spend(sys.getsizeof(value) // 8)
            return hash(marshal.dumps(value, 2))
        if id(value) not in self.known:
            # If it comes again before it is done, it holds itself.
            self.known[id(value)] = len(self.known)
            self.known[id(value)] = hash((name_of_type(kind), *self.inside(value, kind)))
        return self.known[id(value)]

    def inside(self, value, kind):
        marks = []
        base = base_of(kind)
        if base:
            self.spend(base.__len__(value))
            items = [*dict.keys(value), *dict.values(value)] if base is dict else list(base.__iter__(value))
            is_set = base is set or base is frozenset
            marks += [len(items), self.of_all(items, is_set)]
        elif issubclass(kind, int):
            self.spend(int.bit_length(value) // 64)
            marks.append((int.bit_length(value), int.__hash__(value)))
        elif issubclass(kind, str):
            marks.append((str.__len__(value), str.__hash__(value)))
        elif kind is bytearray:
            self.spend(len(value) // 8)
            marks.append(hash(bytes(value)))
        elif id(kind) in PLAIN:
            marks.append(repr(value))
        elif issubclass(kind, io.StringIO):
            marks.append(text_of(value))
        elif issubclass(kind, BaseException):
            marks.append(self.of(BaseException.args.__get__(value)))
        elif issubclass(kind, type):
            return [id(value)]
        elif not is_own(kind):
            self.is_sure = False
        if is_own(kind):
            marks.append(self.of(fields_of(value)))
        return marks

    def of_all(self, items, is_set):
        if {*map(id, map(type, items))} <= ATOMS:
            size = sum(map(sys.getsizeof, items)) // 64
            if size < self.work:
                self.spend(size)
                return hash(marshal.dumps(frozenset(items) if is_set else items, 2))
        marks = [self.of(item) for item in items]
        return hash(tuple(sorted(marks) if is_set else marks))


def base_of(kind):
    """Which of Python's own collections it is, or is made from."""
    return next((base for base in (dict, *SEQUENCES) if issubclass(kind, base)), None)


def is_own(kind):
    module = vars_of_class(kind).get("__module__")
    return type(module) is str and module == "__main__"


def text_of(value):
    try:
        return io.StringIO.getvalue(value)
    except ValueError:
        return None  # It is closed.


class Shown:
    """A value as short text, and a mark that differs when the value does, also in a part that is left out."""

    def __init__(self, value):
        self.parts = PARTS_LIMIT
        # How far it may walk to the last items.
        self.steps = 20_000
        self.inside = set()
        try:
            text = self.show(value, 0)
        except Exception:
            text = f"<{name_of_type(type(value))}>"
        digest = Digest(value)
        self.is_sure = digest.is_sure
        self.mark = (hash(text), digest.mark if digest.is_sure else None)
        self.text = shorten(text, VALUE_LIMIT)

    def is_same(self, old):
        if self.is_sure and old.is_sure:
            return self.mark == old.mark
        return self.mark[0] == old.mark[0]

    def show(self, value, depth):
        self.parts -= 1
        kind = type(value)
        if id(kind) in PLAIN:
            return repr(value)
        if kind is bool:
            return "True" if value else "False"
        if issubclass(kind, enum.Enum):
            name = fields_of(value).get("_name_")
            return f"{name_of_type(kind)}.{name if type(name) is str else '…'}"
        if issubclass(kind, int):
            if int.bit_length(value) > 2_000:
                return f"<a number with about {int(int.bit_length(value) * 0.30103) + 1} digits>"
            return int.__repr__(value)
        if issubclass(kind, str):
            return self.show_text(value, str)
        if issubclass(kind, (bytes, bytearray)):
            return self.show_text(value, bytes if issubclass(kind, bytes) else bytearray)
        if issubclass(kind, FUNCTIONS):
            return f"<function {function_name(value)}>"
        if issubclass(kind, type):
            return f"<class {name_of_type(value)}>"
        waiting = next((name for waits, name in WAITING.items() if kind is waits), None)
        if waiting:
            code = getattr(value, "gi_code", None) or getattr(value, "cr_code", None) or getattr(value, "ag_code", None)
            return f"<{waiting} {code.co_name.strip('<>')}>" if code.co_name != "<genexpr>" else "<generator>"
        if id(value) in self.inside or depth >= DEPTH_LIMIT or self.parts <= 0:
            return "…"
        self.inside.add(id(value))
        try:
            return self.show_inside(value, kind, depth)
        finally:
            self.inside.discard(id(value))

    def show_text(self, value, base):
        length = base.__len__(value)
        if length <= VALUE_LIMIT:
            return joined(base.__repr__(value))
        start = base.__getitem__(value, slice(0, VALUE_LIMIT // 2))
        end = base.__getitem__(value, slice(-20, None))
        return f"{joined(base.__repr__(start))} … {joined(base.__repr__(end))} ({length:,} long)"

    def show_inside(self, value, kind, depth):
        name = name_of_type(kind)
        if issubclass(kind, dict):
            return self.show_dict(value, "" if kind is dict else name, depth)
        base = base_of(kind)
        if base:
            if base is tuple and type(names := vars_of_class(kind).get("_fields")) is tuple:
                return self.show_fields(name, dict(zip(names, tuple.__iter__(value))), depth)
            count = base.__len__(value)
            if not count and base in (set, frozenset):
                return f"{name}()"
            opened, closed = SEQUENCES[base]
            inner = ", ".join(self.some(base.__iter__(value), count, lambda item: self.show(item, depth + 1)))
            text = f"{opened}{inner}{',' if base is tuple and count == 1 else ''}{closed}"
            return text if kind is list or kind is tuple or kind is set else f"{name}({text})"
        if id(kind) in VIEWS:
            return f"{name}([{', '.join(self.some(iter(value), len(value), lambda item: self.show(item, depth + 1)))}])"
        if issubclass(kind, BaseException):
            args = BaseException.args.__get__(value)
            return f"{name}({', '.join(self.some(iter(args), len(args), lambda item: self.show(item, depth + 1)))})"
        if issubclass(kind, io.StringIO):
            text = text_of(value)
            return "<StringIO, closed>" if text is None else f"<StringIO {self.show_text(text, str)}>"
        if is_own(kind):
            return self.show_fields(name, fields_of(value), depth)
        return f"<{name}>"

    def show_dict(self, value, name, depth):
        def pair(item):
            return f"{self.show(item[0], depth + 1)}: {self.show(item[1], depth + 1)}"

        text = f"{{{', '.join(self.some(iter(dict.items(value)), dict.__len__(value), pair))}}}"
        return f"{name}({text})" if name else text

    def show_fields(self, name, fields, depth):
        pair = lambda item: f"{item[0]}={self.show(item[1], depth + 1)}"
        return f"{name}({', '.join(self.some(iter(fields.items()), len(fields), pair))})"

    def some(self, items, count, show):
        """The first items and the last three, with how many are between them."""
        if count <= ITEMS_LIMIT:
            return [show(item) if self.parts > 0 else "…" for item in items]
        # The last ones need a walk past the rest.
        last_count = 3 if count <= self.steps else 0
        self.steps -= count if last_count else 0
        first = list(itertools.islice(items, ITEMS_LIMIT - last_count))
        left_out = count - len(first) - last_count
        last = list(itertools.islice(items, left_out, None)) if last_count else []
        return [*map(show, first), f"… {left_out:,} more …", *map(show, last)]


def vars_of_class(kind):
    return type.__dict__["__dict__"].__get__(kind)


def shorten(text, limit):
    """Keeps the end, so that brackets close and what was added last shows."""
    return text if len(text) <= limit else f"{text[: limit * 2 // 3]} … {text[-limit // 4 :]}"


# What joins two pictures into one, such as the members of a family. Python shows it as a code.
JOINER = re.compile(r"(?<=[^\x00-\x7f])\\u200d(?=[^\x00-\x7f])")


def joined(text):
    return JOINER.sub("\u200d", text)


def function_name(function):
    if type(function) is types.MethodType:
        function = function.__func__
    name = getattr(function, "__qualname__", "") if type(function) in FUNCTIONS else ""
    return str(name).rpartition("<locals>.")[2]


class Part:
    """One statement, or the first lines of one that has others inside, such as `for x in items:`."""

    def __init__(self, node, parent, where):
        self.kind = "Case" if isinstance(node, ast.match_case) else type(node).__name__
        self.parent = parent
        # Which list of the parent holds it, such as "body" or "orelse".
        self.where = where
        self.name = getattr(node, "name", None)
        start = node.pattern if self.kind == "Case" else node
        above = min(getattr(node, "decorator_list", []), key=lambda d: d.lineno, default=start)
        self.first = (above.lineno, 0 if above is not start else start.col_offset)
        self.start = start.lineno
        self.last = (node.body[-1].end_lineno, node.body[-1].end_col_offset) if self.kind == "Case" else (node.end_lineno, node.end_col_offset)
        self.end = self.last[0]
        heads = []
        body = getattr(node, "cases" if self.kind == "Match" else "body", None)
        self.has_body = isinstance(body, list)
        if self.has_body:
            heads = [getattr(node, name, None) for name in ("test", "iter", "type", "subject", "guard", "pattern", "args", "returns")]
            heads += [item.context_expr for item in getattr(node, "items", [])] + getattr(node, "bases", [])
            inner = [n for head in heads if head for n in ast.walk(head)]
            self.end = max([self.start, *(n.end_lineno for n in inner if hasattr(n, "end_lineno"))])
        targets = getattr(node, "targets", None) or [getattr(node, "target", None)]
        if self.kind == "AnnAssign" and node.value is None or self.kind not in ("Assign", "AugAssign", "AnnAssign", "For", "AsyncFor"):
            targets = []
        # The names of its comprehensions are their own, also when the function has the same ones.
        heads = heads if self.has_body else [node]
        around = [n for head in heads if head for n in ast.walk(head) if isinstance(n, (ast.ListComp, ast.SetComp, ast.DictComp))]
        inner = [n for comprehension in around for g in comprehension.generators for n in ast.walk(g.target)]
        self.inner = {n.id for n in inner if isinstance(n, ast.Name)}
        self.gives = [n.id for target in targets for n in ast.walk(target) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)]

    def has_inside(self, part, where="body"):
        while part and part.parent is not self:
            part = part.parent
        return part is not None and part.where == where


def read_parts(tree):
    """The parts of a program. Marks each `pass`, `break` and `continue`, which Python may leave out."""
    parts = []

    def add(node, parent, where):
        part = Part(node, parent, where)
        parts.append(part)
        for name, inner in ast.iter_fields(node):
            if isinstance(inner, list) and inner and isinstance(inner[0], (ast.stmt, ast.ExceptHandler, ast.match_case)):
                add_all(inner, part, name, isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)))

    def add_all(nodes, parent, where, may_have_docstring):
        for node in list(nodes):
            add(node, parent, where)
            is_text = isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and not may_have_docstring
            if is_text or isinstance(node, (ast.Pass, ast.Break, ast.Continue)) or isinstance(node, ast.AnnAssign) and not node.value:
                # Reading a name that is always there does nothing, but Python has to do it.
                seen = ast.copy_location(ast.Expr(ast.copy_location(ast.Name("__name__", ast.Load()), node)), node)
                nodes.insert(nodes.index(node), seen)

    add_all(tree.body, None, "body", True)
    return parts


class Code:
    """One function of the learner, with the part that each of its instructions belongs to."""

    def __init__(self, code, parts, is_module):
        self.code = code
        self.is_module = is_module
        self.is_small = code.co_name in ("<lambda>", "<genexpr>")
        self.is_generator = bool(code.co_flags & (inspect.CO_GENERATOR | inspect.CO_ASYNC_GENERATOR))
        self.name = "" if is_module else code.co_qualname.rpartition("<locals>.")[2]
        own = [p for p in parts if p.name == code.co_name and p.first[0] == code.co_firstlineno and p.kind != "ClassDef"]
        self.own = own[-1] if own else None
        self.part_at = {}
        # Where a part starts, or goes round: only these instructions are looked at.
        self.stops = set()
        before = None
        for index, (line, _, column, _) in enumerate(code.co_positions()):
            if line is None or column is None:
                continue
            around = [p for p in parts if p.first <= (line, column) < p.last]
            # The one that starts last is the innermost.
            part = max(around, key=lambda p: p.first, default=None)
            if part is None or self.own and not self.is_in_own(part):
                continue
            self.part_at[index * 2] = part
            if part is not before:
                self.stops.add(index * 2)
            before = part
        # In a loop the first instruction of a part is not always the one it goes back to.
        self.stops |= {target for target in dis.findlabels(code.co_code) if target in self.part_at}
        # After an instruction without a place, the same part can start anew.
        places = sorted(self.part_at)
        self.stops |= {b for a, b in zip(places, places[1:]) if any(at not in self.part_at for at in range(a + 2, b, 2))}

    def is_in_own(self, part):
        while part.parent and part.parent is not self.own:
            part = part.parent
        return part.parent is self.own


class Running:
    """One call of a function that has not ended."""

    def __init__(self, code, line):
        self.code = code
        self.call = ""
        self.line = line
        # As they were at the last look. None if nobody looked, so nothing is known to have changed.
        self.names = None
        # The names of the comprehension that ran at the last look.
        self.inner = set()
        # The part that is running. What it did is known when the next one starts.
        self.part = None
        # Where the part started, and the last instruction seen of it.
        self.started_at = 0
        self.at = 0
        # It handed out a value in this part and was told so.
        self.has_waited = False
        # Python closes a generator that nobody needs any more. That is a step only if code runs then:
        # where it waited, and later how it was when another part started.
        self.is_closing = False
        self.closed_in = None
        self.closing = None
        # The last step here was about an error.
        self.told_error = False
        # The error came back from a call, and it is not known yet whether this function handles it.
        self.arrived = None


class Cut(BaseException):
    """Ends the run once there are enough steps."""


class Recorder:
    def __init__(self, tree, send):
        self.send = send
        parts = read_parts(tree)
        module = compile(tree, CODE, "exec")
        self.module = module
        self.codes = {}
        waiting = [module]
        while waiting:
            code = waiting.pop()
            # The inside of a class statement is not followed, but its functions are.
            if code is module or code.co_flags & inspect.CO_OPTIMIZED:
                self.codes[id(code)] = Code(code, parts, code is module)
            waiting += [c for c in code.co_consts if isinstance(c, types.CodeType)]
        self.running = {}
        self.stack = []
        self.outside = {}
        self.hidden_names = set()
        self.is_setup = True
        self.steps = 0
        self.events = 0
        self.is_over = False
        self.is_skipping = False
        self.has_skipped = False
        self.skipped = 0
        # The error that is on its way out of a call, and through how many calls it went.
        self.leaving = None
        self.passed = 0
        self.waiting = []
        self.waiting_size = 0
        self.sent = 0
        self.last = 0.0
        # What was printed since the last step, and how much of it there was no room for.
        self.printed = ""
        self.unprinted = 0
        self.limit = sys.getrecursionlimit()
        self.depth_around = len(inspect.stack(0))

    # The run -----------------------------------------------------------------

    def follow(self):
        """Asks Python to tell what happens in the learner's own code, and only there where it can."""
        monitor = sys.monitoring
        tool, events = monitor.DEBUGGER_ID, monitor.events
        monitor.use_tool_id(tool, "step-through")
        handlers = {
            events.PY_START: self.on_start,
            events.PY_RESUME: self.on_resume,
            events.PY_THROW: self.on_throw,
            events.INSTRUCTION: self.on_instruction,
            events.PY_YIELD: self.on_yield,
            events.PY_RETURN: self.on_return,
            events.PY_UNWIND: self.on_unwind,
            events.RAISE: self.on_raise,
            events.RERAISE: self.on_raise_again,
            events.EXCEPTION_HANDLED: self.on_handled,
        }
        for event, handler in handlers.items():
            monitor.register_callback(tool, event, self.told_of(event, handler))
        local = events.PY_START | events.PY_RESUME | events.INSTRUCTION | events.PY_YIELD | events.PY_RETURN
        for code in self.codes.values():
            monitor.set_local_events(tool, code.code, local)
        # These exist only for all code at once.
        monitor.set_events(tool, events.PY_THROW | events.PY_UNWIND | events.RAISE | events.RERAISE | events.EXCEPTION_HANDLED)
        sys.setrecursionlimit(self.limit + ROOM)
        # Code that asks gets the limit it has.
        self.functions = sys.getrecursionlimit, sys.setrecursionlimit
        sys.getrecursionlimit, sys.setrecursionlimit = lambda: self.limit, self.set_limit

    def set_limit(self, limit, /):
        self.functions[1](limit + ROOM)
        self.limit = limit

    def leave(self):
        if sys.monitoring.get_tool(sys.monitoring.DEBUGGER_ID):
            sys.monitoring.free_tool_id(sys.monitoring.DEBUGGER_ID)
            sys.getrecursionlimit, sys.setrecursionlimit = self.functions
            sys.setrecursionlimit(1_000)

    def told_of(self, event, handler):
        is_instruction = event == sys.monitoring.events.INSTRUCTION
        is_start = event == sys.monitoring.events.PY_START
        off = sys.monitoring.DISABLE

        def tell(code, at, value=None):
            own = self.codes.get(id(code))
            if own is None or self.is_over:
                return None
            if is_instruction and at not in own.stops:
                return off
            frame = sys._getframe(1)
            if is_start:
                now = Running(own, frame.f_lineno)
                self.return_to(frame.f_back)
                if len(self.stack) + self.depth_around >= self.limit:
                    # Python's own limit is further away here, so this is the one that counts.
                    raise RecursionError("maximum recursion depth exceeded")
                self.running[frame] = now
                self.stack.append(now)
            else:
                now = self.running.get(frame)
                if now is None:
                    return None
                if not self.stack or self.stack[-1] is not now:
                    self.return_to(frame.f_back)
                    self.stack.append(now)
            try:
                handler(frame, now, at, value)
            except (Exception, MemoryError):
                pass  # A mistake or no room left in here must not reach the learner's code.
            self.events += 1
            if self.steps >= STEP_LIMIT or self.events >= EVENT_LIMIT:
                self.end()
            return None

        return tell

    def return_to(self, frame):
        """The running calls end with the one that this frame belongs to, or is called from."""
        while frame and frame not in self.running:
            frame = frame.f_back
        caller = self.running.get(frame)
        if caller in self.stack:
            del self.stack[self.stack.index(caller) + 1 :]
        elif caller is None:
            self.stack.clear()

    def end(self):
        self.is_over = True
        self.flush()
        self.send(kind="cut", steps=self.steps)
        # Code can catch this error and go on, so the page ends the run when it hears this.
        self.send(kind="done")
        raise Cut

    def on_start(self, frame, now, at, _):
        now.call = "" if now.code.is_module else self.name_call(frame, now)
        if now.code.is_module or now.code.is_small:
            now.names = {}
            return
        if self.is_skipping:
            self.skipped += 1
            return
        given = arguments_of(frame.f_code, frame.f_locals)
        now.names = {}
        variables = self.look(frame, now, given)
        self.add(now, "start", variables=variables, part=now.code.own, given=[g for g in given if g != "self"])

    def on_resume(self, frame, now, at, _):
        if not now.code.is_small:
            self.add(now, "resume", variables=self.look(frame, now))

    def on_throw(self, frame, now, at, error):
        now.is_closing = type(error) is GeneratorExit
        if now.is_closing:
            now.closed_in, now.part = now.part, None

    def on_instruction(self, frame, now, at, _):
        part = now.code.part_at[at]
        if part is now.part and at > now.at:
            now.at = at
            return
        if now.is_closing:
            if part is now.closed_in:
                return  # It only passes the error on.
            now.is_closing = False
            if not now.code.is_small:
                now.closing = part, self.look(frame, now)
        if now.part:
            # Back inside the same part: one round of a comprehension, unless the whole part starts again.
            is_round = part is now.part and at > now.started_at
            self.finish(frame, now, part, only_changes=is_round or now.has_waited and not now.part.gives or now.code.is_small)
            if is_round:
                now.at = at
                return
        elif now.names is None:
            self.look(frame, now)
        now.part = part
        now.line = part.start
        now.started_at = now.at = at
        now.has_waited = False

    def on_yield(self, frame, now, at, value):
        waits = now.code.code.co_flags & inspect.CO_COROUTINE
        self.add(now, "wait" if waits else "yield", value=Shown(value).text, variables=self.look(frame, now))
        now.has_waited = True
        self.forget(now)

    def on_return(self, frame, now, at, value):
        part, code = now.code.part_at.get(at), now.code
        is_said = part is not None and part.kind == "Return"
        if now.part and not (is_said and now.part is part) and not code.is_small:
            self.finish(frame, now, None, only_changes=now.has_waited)
        if not code.is_module and not (code.is_small and code.is_generator):
            what = "spent" if code.is_generator else "return" if is_said or code.is_small or value is not None else "end"
            self.add(now, what, value=Shown(value).text, variables=self.look(frame, now), part=part if is_said else None)
        self.forget(now)
        del self.running[frame]
        if len(self.stack) < DEEP // 2:
            self.is_skipping = False

    def on_unwind(self, frame, now, at, error):
        try:
            if type(error) is Cut or type(error) is GeneratorExit:
                return
            if now.arrived and (self.passed <= 3 or len(self.stack) == 1):
                self.tell_arrival(frame, now)
            elif now.arrived:
                self.skipped += 1
            if not now.told_error and not now.arrived and not self.is_skipping:
                self.add(now, "leaves", value=describe_error(error)[0], variables=self.look(frame, now))
            self.leaving = error
            self.passed += 1
        finally:
            self.forget(now)
            del self.running[frame]

    def on_raise(self, frame, now, at, error):
        if type(error) is Cut or type(error) is GeneratorExit and (now.is_closing or now.closing):
            return
        is_loop = now.part and now.part.kind == "AsyncFor"
        if type(error) is StopAsyncIteration and is_loop:
            return  # How such a loop learns that there is nothing left.
        if self.leaving is error:
            self.leaving = None
            now.arrived = error
            return
        self.leaving = None
        self.passed = 0
        if type(error) is RecursionError:
            self.is_skipping = False
        self.tell_error(frame, now, "error", error)

    def on_raise_again(self, frame, now, at, error):
        if type(error) is Cut or now.part is None:
            return
        if now.part.kind == "Raise":
            self.tell_error(frame, now, "again", error)
            return
        # Python does this by itself after a finally, or when nothing here catches the error.
        self.finish(frame, now, None)
        now.part = None

    def on_handled(self, frame, now, at, error):
        if now.arrived:
            self.tell_arrival(frame, now)

    def tell_arrival(self, frame, now):
        error, now.arrived = now.arrived, None
        self.tell_error(frame, now, "arrives", error)

    def tell_error(self, frame, now, what, error):
        value, is_sentence = describe_error(error)
        inner = now.part.inner if now.part else ()
        self.add(now, what, value=value, note="sentence" if is_sentence else None, variables=self.look(frame, now, inner=inner))
        now.told_error = True
        # Said already, so the next line does not say it again.
        now.part = None

    def forget(self, now):
        if now in self.stack:
            del self.stack[self.stack.index(now) :]

    # What a step says ---------------------------------------------------------

    def finish(self, frame, now, next_part, only_changes=False):
        """The step for the part that just ran, now that its effect is known."""
        part = now.part
        if self.is_skipping:
            self.skipped += 1
            return
        was_seen = now.names is not None
        variables = self.look(frame, now, inner=part.inner if only_changes else ())
        has_changes = any(v["change"] for v in variables[0]) or variables[1] or self.printed
        if only_changes and not has_changes:
            return
        note = None if only_changes else note_on(part, next_part)
        if not has_changes and note is None and part.kind in ("Try", "TryStar", "With", "AsyncWith", "Match"):
            return
        if part.kind == "Return" and next_part and next_part.kind in ("With", "AsyncWith") and not has_changes:
            return  # It only closes the block on its way out.
        names = now.names or {}
        kept = [n for n in part.gives if (shown := names.get(n) or self.outside.get(n)) and shown.is_sure] if was_seen and not only_changes else []
        if note == "over" or len(kept) != len(part.gives):
            kept = []
        self.add(now, "line", note=note or (None if was_seen else "unseen"), variables=variables, kept=kept)

    def look(self, frame, now, given=None, inner=()):
        """The variables, each with what is new since the last look, and the names that are gone."""
        if self.is_skipping:
            return [], [], 0
        is_module = now.code.is_module
        around_names = frame.f_code.co_freevars
        own = {} if is_module else {k: v for k, v in frame.f_locals.items() if not k.startswith(".")}
        before = now.names
        # Inside a comprehension its x hides the function's own x, which stays as it was.
        # At its second round the last look may have found it here already.
        known = {n for n in before or () if n not in now.inner or INNER + n in before}
        hidden_own = {name: before[name] for name in inner if name in known and name in own}
        for name in hidden_own:
            own[INNER + name] = own.pop(name)
        found = self.compare(own, before, around_names)
        found = found[0], [n for n in found[1] if n not in hidden_own and not n.startswith(INNER) and n not in now.inner], {**found[2], **hidden_own}
        if before is not None:
            now.inner = set(inner)
        if given is not None:
            # At the start only what the call gave is new.
            for variable, name in zip(found[0], own):
                if name not in given:
                    variable["change"] = None
        now.names = found[2]
        outside = self.compare(self.names_around(frame), self.outside, None if is_module else True)
        self.outside = outside[2]
        # What just changed is never the part that is left out.
        variables = found[0] + outside[0]
        hidden = max(0, len(variables) - VARIABLE_LIMIT)
        if hidden:
            kept = {id(v) for v in sorted(variables, key=lambda v: v["change"] is None)[:VARIABLE_LIMIT]}
            variables = [v for v in variables if id(v) in kept]
        gone = [f"{n} inside the function" if n in self.outside else n for n in found[1]]
        gone += [f"{n} outside the function" if n in own else n for n in outside[1]]
        return variables, [cut_name(n) for n in gone[:VARIABLE_LIMIT]], hidden

    def names_around(self, frame):
        """The learner's own names outside functions, and what is kept on their classes and functions."""
        around = {}
        for name, value in frame.f_globals.items():
            kind = type(value)
            if name.startswith("__") or name in self.hidden_names or issubclass(kind, types.ModuleType):
                continue
            if issubclass(kind, type):
                if is_own(value) and not issubclass(value, (tuple, enum.Enum)):
                    on_class = vars_of_class(value).items()
                    around |= {f"{name}.{k}": v for k, v in on_class if type(k) is str and not k.startswith("__") and is_plain_member(v)}
            elif kind is types.FunctionType:
                if type(value.__module__) is str and value.__module__ == "__main__":
                    around |= {f"{name}.{k}": v for k, v in value.__dict__.items() if type(k) is str and not k.startswith("__")}
            elif not issubclass(kind, FUNCTIONS):
                around[name] = value
        return around

    def compare(self, values, before, are_outside):
        found, after = [], {}
        for name, value in values.items():
            shown = after[name] = Shown(value)
            old = before.get(name) if before is not None else shown
            is_same = old is not None and shown.is_same(old)
            found.append({
                "name": cut_name(name.removeprefix(INNER)),
                "value": shown.text,
                "change": None if is_same else "new" if old is None else "inside" if old.text == shown.text else "changed",
                "was": None if is_same or old is None else old.text,
                "isInner": name.startswith(INNER),
                "isOutside": are_outside is True or are_outside is not None and name in are_outside,
            })
        return found, [name for name in before or () if name not in values], after

    def name_call(self, frame, now):
        values = frame.f_locals
        given = [shorten(Shown(values[n]).text, 24) for n in arguments_of(frame.f_code, values) if n != "self"]
        return cut_name(f"{now.code.name or frame.f_code.co_name}({', '.join(given)})")

    def add(self, now, what, variables, note=None, value=None, part=None, given=(), kept=()):
        if self.is_skipping:
            self.skipped += 1
            return
        if now.closing:
            (closing_part, before), now.closing = now.closing, None
            printed, self.printed, unprinted, self.unprinted = self.printed, "", self.unprinted, 0
            self.add(now, "close", before, part=closing_part)
            self.printed, self.unprinted = printed, unprinted
        part = part or now.part
        found, gone, hidden = variables
        if part:
            now.line = part.start
        now.told_error = False
        if self.unprinted:
            self.printed = f"{self.printed.removesuffix(chr(10))}\n… ({self.unprinted:,} more characters are not shown) …\n"
        step = {
            "what": what,
            "lines": [part.start, part.end] if part else [now.line, now.line],
            "in": cut_name(now.code.code.co_name if now.code.is_small else now.code.name),
            "note": note,
            "name": cut_name(part.name) if note == "defines" else None,
            "value": value,
            "given": [cut_name(name) for name in given][:VARIABLE_LIMIT],
            "kept": [cut_name(name) for name in kept][:VARIABLE_LIMIT],
            "variables": found,
            "gone": gone,
            "hidden": hidden,
            "stack": [{"call": r.call, "line": r.line} for r in self.stack[-STACK_LIMIT:]],
            "deeper": max(0, len(self.stack) - STACK_LIMIT),
            "printed": self.printed,
            "skipped": self.skipped,
            "isSetup": self.is_setup,
        }
        self.printed = ""
        self.unprinted = self.skipped = 0
        self.steps += 1
        if self.steps >= SKIP_FROM and len(self.stack) > DEEP and not self.has_skipped:
            self.is_skipping = self.has_skipped = True
            for running in self.stack:
                running.names = None
        size = len(json.dumps(step))
        if self.waiting_size + size > BATCH_LIMIT:
            self.flush()
        self.waiting.append(step)
        self.waiting_size += size
        # At once at first, so that the last steps before code that hangs are there.
        if self.sent < 200 or time.monotonic() - self.last > 0.1:
            self.flush()

    def flush(self):
        if self.waiting:
            self.send(kind="steps", steps=self.waiting)
            self.waiting = []
            self.waiting_size = 0
            self.sent += 1
            self.last = time.monotonic()


class Heard(io.TextIOBase):
    """Keeps what the learner's code prints for the next step."""

    def __init__(self, recorder):
        self.recorder = recorder

    def writable(self):
        return True

    def write(self, text):
        if not isinstance(text, str):
            raise TypeError(f"write() argument must be str, not {type(text).__name__}")
        kept = text[: max(0, PRINTED_LIMIT - len(self.recorder.printed))]
        self.recorder.printed += kept
        self.recorder.unprinted += len(text) - len(kept)
        return len(text)


def is_plain_member(value):
    """Whether a class keeps this as a value, and not as a method or a field of its objects."""
    kind = type(value)
    return not issubclass(kind, (*FUNCTIONS, type, property, classmethod, staticmethod, types.MemberDescriptorType, types.GetSetDescriptorType))


def arguments_of(code, values):
    """The names of what a call gives to a function."""
    count = code.co_argcount + code.co_kwonlyargcount
    count += bool(code.co_flags & inspect.CO_VARARGS) + bool(code.co_flags & inspect.CO_VARKEYWORDS)
    return [name for name in code.co_varnames[:count] if name in values and not name.startswith(".")]


def cut_name(name):
    return shorten(str(name), NAME_LIMIT)


def describe_error(error):
    """The error as Python names it, or one plain sentence about it. The second value tells which."""
    kind = type(error)
    # Not str(error), which can be the learner's code.
    parts = BaseException.args.__get__(error)
    is_text = len(parts) == 1 and issubclass(type(parts[0]), str) and not issubclass(kind, KeyError)
    text = str.__str__(parts[0]) if is_text else ", ".join(Shown(p).text for p in parts)
    if issubclass(kind, OSError) and len(parts) > 1:
        text = OSError.__str__(error)
    if issubclass(kind, SyntaxError):
        text = str(parts[0]) if parts else ""
    message = f"{name_of_type(kind)}: {text}" if text else name_of_type(kind)
    if plain := in_plain_words(error, message):
        return plain, True
    return shorten(message, MESSAGE_LIMIT), False


def note_on(part, next_part):
    """What cannot be seen from the variables: which way it goes on."""
    kind = part.kind
    if kind in ("FunctionDef", "AsyncFunctionDef", "ClassDef"):
        return "defines"
    if kind in ("Import", "ImportFrom"):
        return "imports"
    if kind in ("Break", "Continue", "Pass"):
        return kind.lower()
    if kind == "Return":
        return "before return"
    return {
        "If": ("true", "false"),
        "While": ("true", "false"),
        "For": ("round", "over"),
        "AsyncFor": ("round", "over"),
        "ExceptHandler": ("caught", "not caught"),
        "Case": ("fits", "does not fit"),
    }.get(kind, (None, None))[0 if part.has_inside(next_part) else 1]


def names_made_by(source):
    nodes = list(ast.walk(ast.parse(source)))
    stored = {n.id for n in nodes if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
    return stored | {n.name for n in nodes if isinstance(n, (ast.FunctionDef, ast.ClassDef, ast.ExceptHandler)) and n.name}


def trace(code, call, send_line):
    """Records what the learner's code does during `call`, which is one test or one line of code."""
    send = sender(send_line)
    builtins.input = no_input
    learner = {"__name__": "__main__", "__builtins__": builtins}
    register(CODE, code)
    register(TEST, call)
    recorder = None
    error = None
    Digest.seconds = 0.0
    try:
        # As the learner wrote it, so that a mistake is told like everywhere else.
        compile(code, CODE, "exec")
        recorder = Recorder(ast.parse(code), send)
        sys.stdout = sys.stderr = Heard(recorder)
        test = compile(call, TEST, "exec")
        recorder.follow()
        exec(recorder.module, learner)
        recorder.flush()
        # The names that only the test makes are not the learner's.
        recorder.hidden_names = names_made_by(call) - set(learner)
        recorder.is_setup = False
        recorder.steps = recorder.events = recorder.skipped = recorder.unprinted = 0
        recorder.has_skipped = False
        recorder.printed = ""
        recorder.stack.clear()
        exec(test, learner)
    except BaseException as raised:
        error = raised
    finally:
        if recorder:
            recorder.leave()
        if not (recorder and recorder.is_over):
            if recorder:
                recorder.flush()
            # Otherwise a step has said it, or the test only found a wrong value.
            if error and not (recorder and (recorder.steps or type(error) is AssertionError)):
                send(kind="problem", **describe(error, call))
            send(kind="done")

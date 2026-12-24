

# Records one run of the learner's code, line by line, for the step-through.
#
# scripts/runner-frame.ts puts this file behind harness.py: both are one program, and
# src/runner/trace.ts reads the lines. A value is written down as text at once, so going back shows
# what it was then. No code of the learner runs for that, so no __repr__ is called: it could fail,
# be slow or change the run.

import collections
import datetime
import decimal
import dis
import enum
import fractions
import itertools
import pathlib
import types
import uuid

STEP_LIMIT = 1_000
# A loop can go round without a step to show.
EVENT_LIMIT = 20_000
VARIABLE_LIMIT = 30
STACK_LIMIT = 8
VALUE_LIMIT = 200
NAME_LIMIT = 60
PRINTED_LIMIT = 1_000
BATCH_LIMIT = 20_000
# How much of one value is looked at: items of one collection, levels, and parts in all.
ITEMS_LIMIT = 20
DEPTH_LIMIT = 6
PARTS_LIMIT = 300
COMPARED_LIMIT = 2_000

PLAIN = {
    float, complex, type(None), type(...), type(NotImplemented), range, decimal.Decimal, fractions.Fraction,
    datetime.date, datetime.datetime, datetime.time, datetime.timedelta, pathlib.PosixPath, pathlib.PurePosixPath, uuid.UUID,
}
SEQUENCES = {list: "[]", tuple: "()", set: "{}", frozenset: "{}", collections.deque: "[]"}
VIEWS = (type({}.keys()), type({}.values()), type({}.items()))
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


class Shown:
    """A value as short text, and a mark that differs when the value does, also in a part that is left out."""

    def __init__(self, value):
        self.parts = PARTS_LIMIT
        self.inside = set()
        self.unseen = []
        try:
            text = self.show(value, 0)
        except Exception:
            text = f"<{name_of_type(type(value))}>"
        self.mark = hash((text, *self.unseen))
        self.text = shorten(text, VALUE_LIMIT)

    def show(self, value, depth):
        self.parts -= 1
        kind = type(value)
        if kind in PLAIN:
            return repr(value)
        if kind is bool:
            return "True" if value else "False"
        if issubclass(kind, enum.Enum):
            return f"{name_of_type(kind)}.{fields_of(value).get('_name_')}"
        if issubclass(kind, int):
            if int.bit_length(value) > 2_000:
                self.unseen.append(int.__hash__(value))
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
        if kind in WAITING:
            code = getattr(value, "gi_code", None) or getattr(value, "cr_code", None) or getattr(value, "ag_code", None)
            return f"<{WAITING[kind]} {code.co_name.strip('<>')}>" if code.co_name != "<genexpr>" else "<generator>"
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
            return base.__repr__(value)
        # The hash of a text is kept with it, so this is fast the next time.
        self.unseen.append(hash(base.__str__(value)) if base is str else length)
        start = base.__getitem__(value, slice(0, VALUE_LIMIT // 2))
        end = base.__getitem__(value, slice(-20, None))
        return f"{base.__repr__(start)} … {base.__repr__(end)} ({length:,} long)"

    def show_inside(self, value, kind, depth):
        name = name_of_type(kind)
        if issubclass(kind, dict):
            return self.show_dict(value, "" if kind is dict else name, depth)
        base = next((base for base in SEQUENCES if issubclass(kind, base)), None)
        if base:
            if base is tuple and (names := vars_of_class(kind).get("_fields")):
                return self.show_fields(name, dict(zip(names, tuple.__iter__(value))), depth)
            count = base.__len__(value)
            if not count and base in (set, frozenset):
                return f"{name}()"
            opened, closed = SEQUENCES[base]
            inner = ", ".join(self.some(base.__iter__(value), count, lambda item: self.show(item, depth + 1)))
            text = f"{opened}{inner}{',' if base is tuple and count == 1 else ''}{closed}"
            return text if kind in (list, tuple, set) else f"{name}({text})"
        if kind in VIEWS:
            return f"{name}([{', '.join(self.some(iter(value), len(value), lambda item: self.show(item, depth + 1)))}])"
        if issubclass(kind, BaseException):
            args = BaseException.args.__get__(value)
            return f"{name}({', '.join(self.some(iter(args), len(args), lambda item: self.show(item, depth + 1)))})"
        if vars_of_class(kind).get("__module__") == "__main__":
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
        every = list(itertools.islice(items, COMPARED_LIMIT)) if count <= COMPARED_LIMIT else None
        first = every[: ITEMS_LIMIT - 3] if every else list(itertools.islice(items, ITEMS_LIMIT))
        last = every[-3:] if every else []
        if every:
            self.unseen += [id(part) for item in every for part in (item if type(item) is tuple else (item,))]
        left_out = f"… {count - len(first) - len(last):,} more …"
        return [*map(show, first), left_out, *map(show, last)]


def vars_of_class(kind):
    return type.__dict__["__dict__"].__get__(kind)


def shorten(text, limit):
    """Keeps the end, so that brackets close and what was added last shows."""
    return text if len(text) <= limit else f"{text[: limit * 2 // 3]} … {text[-limit // 4 :]}"


def function_name(function):
    if type(function) is types.MethodType:
        function = function.__func__
    name = getattr(function, "__qualname__", "") if type(function) in FUNCTIONS else ""
    return str(name).rpartition("<locals>.")[2]


class Part:
    """One statement, or the first lines of one that has others inside, such as `for x in items:`."""

    def __init__(self, node, kind, end, body=None):
        self.kind = kind
        self.start = node.lineno if kind != "Case" else node.pattern.lineno
        # A decorator stands above the line where its function starts.
        self.first = min([self.start, *(d.lineno for d in getattr(node, "decorator_list", []))])
        self.end = end
        self.body = body
        self.name = getattr(node, "name", None)
        # Only these can be told from what a loop does by itself at its end.
        self.can_stop = any(
            isinstance(n, ast.Raise) or isinstance(n, ast.Call) and getattr(n.func, "id", None) == "next"
            for n in ast.walk(node)
        )
        self.returns = any(isinstance(n, ast.Return) for n in ast.walk(node)) if body is None else False


def parts_by_line(source):
    """For each line of the code, the part it belongs to."""
    parts = {}

    def add(node):
        body = getattr(node, "body", None)
        if isinstance(node, ast.match_case):
            part = Part(node, "Case", max(node.pattern.end_lineno, node.body[0].lineno - 1), body)
        elif isinstance(node, ast.Match):
            part = Part(node, "Match", max(node.lineno, node.subject.end_lineno))
        elif isinstance(body, list):
            part = Part(node, type(node).__name__, max(node.lineno, body[0].lineno - 1), body)
            # Comments and blank lines may stand between.
            asks = getattr(node, "test", None) or getattr(node, "iter", None)
            if asks:
                part.end = asks.end_lineno
            elif isinstance(node, ast.ExceptHandler):
                part.end = node.type.end_lineno if node.type else node.lineno
            elif isinstance(node, (ast.With, ast.AsyncWith)):
                part.end = node.items[-1].context_expr.end_lineno
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                # As far as the line of the last argument, which is where the header mostly ends.
                part.end = max([node.lineno, *(n.end_lineno for n in ast.walk(node.args) if hasattr(n, "end_lineno"))])
            else:
                part.end = node.lineno
        else:
            part = Part(node, type(node).__name__, node.end_lineno)
        for number in range(part.first, part.end + 1):
            parts.setdefault(number, part)
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.stmt, ast.ExceptHandler, ast.match_case)):
                add(child)

    for statement in ast.parse(source).body:
        add(statement)
    return parts


class Running:
    """One call of a function that has not ended."""

    def __init__(self, frame, call):
        self.code = frame.f_code
        self.call = call
        self.line = frame.f_lineno
        self.names = {}
        # The part that is running. What it did is known when the next one starts.
        self.part = None
        # Python closes a generator that nobody needs any more. That is no step.
        self.is_closing = False
        # It was waiting. Its end by close() looks the same at first, so this waits for what comes next.
        self.goes_on = False


class Cut(BaseException):
    """Ends the run once there are enough steps."""


class Recorder:
    def __init__(self, module, source, send):
        self.send = send
        self.parts = parts_by_line(source)
        self.codes = set()
        waiting = [module]
        while waiting:
            code = waiting.pop()
            self.codes.add(code)
            waiting += [c for c in code.co_consts if isinstance(c, types.CodeType)]
        self.module = module
        self.running = {}
        self.stack = []
        self.outside = {}
        self.hidden_names = set()
        self.is_setup = True
        self.steps = 0
        self.events = 0
        self.is_over = False
        self.waiting = []
        self.waiting_size = 0
        self.sent = 0
        self.last = 0.0
        # What was printed since the last step.
        self.printed = ""

    # The run -----------------------------------------------------------------

    def start(self, frame, event, arg):
        """Python calls this for each call of any function. Only the learner's own are followed."""
        code = frame.f_code
        if self.is_over or code not in self.codes:
            return None
        if code is not self.module and not code.co_flags & inspect.CO_OPTIMIZED:
            return None  # The inside of a class statement.
        self.safely(self.on_call, frame)
        return self.follow

    def follow(self, frame, event, arg):
        if self.is_over:
            return None
        handler = {"line": self.on_line, "return": self.on_return, "exception": self.on_exception}.get(event)
        if handler:
            self.safely(handler, frame, *(() if event == "line" else (arg,)))
        return self.follow

    def safely(self, handler, *args):
        """A mistake or no room left in here must not reach the learner's code."""
        try:
            handler(*args)
        except (Exception, MemoryError):
            pass
        self.events += 1
        if self.steps >= STEP_LIMIT or self.events >= EVENT_LIMIT:
            self.is_over = True
            self.flush()
            self.send(kind="cut", steps=self.steps)
            # Code can catch this error and go on, so the page ends the run when it hears this.
            self.send(kind="done")
            raise Cut

    def on_call(self, frame):
        now = self.running.get(frame)
        if now:
            now.goes_on = not is_small(now.code)
            self.stack.append(now)
            return
        now = Running(frame, self.name_call(frame))
        self.running[frame] = now
        self.stack.append(now)
        if now.code is self.module or is_small(now.code):
            return
        self.add(now, "start", variables=self.look(frame, now), part=self.parts.get(frame.f_code.co_firstlineno))

    def on_line(self, frame):
        now = self.running[frame]
        part = self.parts.get(frame.f_lineno)
        has_waited = now.goes_on
        if has_waited:
            now.goes_on = False
            self.add(now, "resume", variables=self.look(frame, now))
        if now.part:
            is_same = part is now.part and not (part and part.body)
            self.finish(frame, now, frame.f_lineno, only_changes=is_same or has_waited or is_small(now.code))
        now.line = frame.f_lineno
        now.part = part
        now.is_closing = False

    def on_return(self, frame, value):
        now = self.running[frame]
        how = opcode_at(frame)
        try:
            if how == "YIELD_VALUE":
                waits = now.code.co_flags & inspect.CO_COROUTINE
                self.add(now, "wait" if waits else "yield", value=Shown(value).text, variables=self.look(frame, now))
            elif how in ("RETURN_VALUE", "RETURN_CONST") and not now.is_closing:
                is_said = now.part and now.part.returns
                if now.part and not is_said and not is_small(now.code):
                    self.finish(frame, now, None)
                is_generator = now.code.co_flags & (inspect.CO_GENERATOR | inspect.CO_ASYNC_GENERATOR)
                if now.code is not self.module and not (is_small(now.code) and is_generator):
                    kind = "spent" if is_generator else "end" if not is_said and value is None else "return"
                    self.add(now, kind, value=Shown(value).text, variables=self.look(frame, now))
        finally:
            if self.stack and self.stack[-1] is now:
                self.stack.pop()
            elif now in self.stack:
                del self.stack[self.stack.index(now) :]
            if how != "YIELD_VALUE":
                del self.running[frame]

    def on_exception(self, frame, raised):
        now = self.running[frame]
        kind, error, _ = raised
        if error is None or not isinstance(error, BaseException):
            error = kind()
        if type(error) is Cut:
            return
        if type(error) is GeneratorExit:
            now.is_closing = True
            now.goes_on = False
            return
        if type(error) in (StopIteration, StopAsyncIteration) and not (now.part and now.part.can_stop):
            return  # How a loop learns that there is nothing left.
        now.goes_on = False
        arrives = self.last_error is error and self.last_error_in is not now
        self.last_error, self.last_error_in = error, now
        now.line = frame.f_lineno
        part = self.parts.get(frame.f_lineno)
        note = Shown(error).text if issubclass(type(error), KeyError) else None
        self.add(now, "arrives" if arrives else "error", value=describe_error(error, note), variables=self.look(frame, now), part=part)
        # Said already, so the next line does not say it again.
        now.part = None

    last_error = None
    last_error_in = None

    # What a step says ---------------------------------------------------------

    def finish(self, frame, now, next_line, only_changes=False):
        """The step for the part that just ran, now that its effect is known."""
        part = now.part
        variables = self.look(frame, now)
        has_changes = any(v["change"] for v in variables[0]) or variables[1] or self.printed
        if only_changes and not has_changes:
            return
        note = note_on(part, next_line)
        if not has_changes and note is None and part.kind in ("Try", "TryStar", "With", "AsyncWith", "Match"):
            return
        self.add(now, "line", note=note, variables=variables)

    def look(self, frame, now):
        """The variables, each with what is new since the last look, and the names that are gone."""
        is_module = now.code is self.module
        own = {} if is_module else {k: v for k, v in frame.f_locals.items() if not k.startswith(".")}
        around = {k: v for k, v in frame.f_globals.items() if self.is_shown_outside(k, v)}
        found = self.compare(own, now.names, False) if own or now.names else ([], [])
        outside = self.compare(around, self.outside, not is_module)
        # What just changed is never the part that is left out.
        variables = found[0] + outside[0]
        if len(variables) > VARIABLE_LIMIT:
            kept = sorted(variables, key=lambda v: v["change"] is None)[:VARIABLE_LIMIT]
            hidden = len(variables) - len(kept)
            variables = [v for v in variables if any(v is k for k in kept)]
        else:
            hidden = 0
        return variables, [cut_name(n) for n in (found[1] + outside[1])[:VARIABLE_LIMIT]], hidden

    def is_shown_outside(self, name, value):
        kind = type(value)
        return not (
            name.startswith("__") or name in self.hidden_names or issubclass(kind, (*FUNCTIONS, type, types.ModuleType))
        )

    def compare(self, values, before, is_outside):
        found = []
        for name, value in values.items():
            shown = Shown(value)
            old = before.get(name)
            is_same = old is not None and old.mark == shown.mark
            found.append({
                "name": cut_name(name),
                "value": shown.text,
                "change": None if is_same else "new" if old is None else "inside" if old.text == shown.text else "changed",
                "was": None if is_same or old is None else old.text,
                "isOutside": is_outside,
            })
            before[name] = shown
        gone = [name for name in before if name not in values]
        for name in gone:
            del before[name]
        return found, gone

    def name_call(self, frame):
        code = frame.f_code
        name = code.co_qualname.rpartition("<locals>.")[2]
        if code is self.module:
            return ""
        count = code.co_argcount + code.co_kwonlyargcount
        count += bool(code.co_flags & inspect.CO_VARARGS) + bool(code.co_flags & inspect.CO_VARKEYWORDS)
        values = frame.f_locals
        names = [n for n in code.co_varnames[:count] if n in values and n != "self" and not n.startswith(".")]
        return cut_name(f"{name}({', '.join(shorten(Shown(values[n]).text, 24) for n in names)})")

    def add(self, now, what, variables, note=None, value=None, part=None):
        part = part or now.part
        found, gone, hidden = variables
        step = {
            "what": what,
            "lines": [part.start, part.end] if part else [now.line, now.line],
            "in": cut_name(now.code.co_qualname.rpartition("<locals>.")[2]),
            "note": note,
            "name": cut_name(part.name) if note in ("defines", "caught") and part.name else None,
            "value": value,
            "variables": found,
            "gone": gone,
            "hidden": hidden,
            "stack": [{"call": r.call, "line": r.line} for r in self.stack[-STACK_LIMIT:]],
            "deeper": max(0, len(self.stack) - STACK_LIMIT),
            "printed": self.printed,
            "isSetup": self.is_setup,
        }
        self.printed = ""
        self.steps += 1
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
        self.recorder.printed += text[: max(0, PRINTED_LIMIT - len(self.recorder.printed))]
        return len(text)


def is_small(code):
    """A lambda or a generator expression: one step for each value is enough."""
    return code.co_name in ("<lambda>", "<genexpr>")


def opcode_at(frame):
    code = frame.f_code.co_code
    return dis.opname[code[frame.f_lasti]] if 0 <= frame.f_lasti < len(code) else ""


def cut_name(name):
    return shorten(str(name), NAME_LIMIT)


def describe_error(error, args):
    name = name_of_type(type(error))
    if args:
        return shorten(args, VALUE_LIMIT)
    # Not str(error), which can be the learner's code.
    parts = BaseException.args.__get__(error)
    text = parts[0] if len(parts) == 1 and type(parts[0]) is str else ", ".join(Shown(p).text for p in parts)
    return shorten(f"{name}: {text}" if text else name, VALUE_LIMIT)


def note_on(part, next_line):
    """What cannot be seen from the variables: which way it goes on."""
    kind = part.kind
    if kind in ("FunctionDef", "AsyncFunctionDef", "ClassDef"):
        return "defines"
    if kind in ("Import", "ImportFrom"):
        return "imports"
    if kind in ("Break", "Continue"):
        return kind.lower()
    if not part.body or part.body[0].lineno <= part.end:
        return None
    is_inside = next_line is not None and part.body[0].lineno <= next_line <= part.body[-1].end_lineno
    return {
        "If": ("true", "false"),
        "While": ("true", "false"),
        "For": ("round", "over"),
        "AsyncFor": ("round", "over"),
        "ExceptHandler": ("caught", "not caught"),
        "Case": ("fits", "does not fit"),
    }.get(kind, (None, None))[0 if is_inside else 1]


def trace(code, call, send_line):
    """Records what the learner's code does during `call`, which is one test or one line of code."""
    send = sender(send_line)
    builtins.input = no_input
    learner = {"__name__": "__main__", "__builtins__": builtins}
    register(CODE, code)
    register(TEST, call)
    recorder = None
    error = None
    try:
        module = compile(code, CODE, "exec")
        recorder = Recorder(module, code, send)
        sys.stdout = sys.stderr = Heard(recorder)
        test = compile(call, TEST, "exec")
        sys.settrace(recorder.start)
        exec(module, learner)
        sys.settrace(None)
        recorder.flush()
        # The names that only the test makes are not the learner's.
        recorder.hidden_names = set(test.co_names) - set(learner)
        recorder.is_setup = False
        recorder.steps = recorder.events = 0
        recorder.printed = ""
        recorder.stack.clear()
        sys.settrace(recorder.start)
        exec(test, learner)
    except BaseException as raised:
        error = raised
    finally:
        sys.settrace(None)
        if not (recorder and recorder.is_over):
            if recorder:
                recorder.flush()
            # Otherwise a step has said it, or the test only found a wrong value.
            if error and not (recorder and (recorder.steps or type(error) is AssertionError)):
                send(kind="problem", **describe(error, call))
            send(kind="done")

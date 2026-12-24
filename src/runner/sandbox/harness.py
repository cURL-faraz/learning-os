"""Runs the learner's code and an exercise's tests, and reports each step as one JSON line.

src/runner/events.ts reads the lines. This file runs only inside the sandbox (docs/adr/0008).
"""

import ast
import builtins
import inspect
import io
import json
import linecache
import re
import sys
import time
import traceback

CODE = "your code"
TEST = "the test"
HERE = (lambda: None).__code__.co_filename
OUTPUT_LIMIT = 20_000
# JSON can turn one character into six, and the frame ends a run that sends a line of over 65,536.
PART_LIMIT = 10_000
MESSAGE_LIMIT = 600
DETAIL_LIMIT = 4_000


def cut(text, limit):
    """Keeps both ends: a traceback names the error last."""
    if len(text) <= limit:
        return text
    half = limit // 2
    return f"{text[:half]}\n… (cut) …\n{text[-half:]}"


class Printed(io.TextIOBase):
    """Sends what is printed at once, then in batches when there is a lot, up to a limit."""

    def __init__(self, send):
        self.emit = send
        self.room = OUTPUT_LIMIT
        self.is_cut = False
        self.waiting = []
        self.sent = 0
        self.last = 0.0

    def writable(self):
        return True

    def write(self, text):
        if not self.is_cut:
            self.waiting.append(text[: self.room])
            self.is_cut = len(text) > self.room
            self.room -= len(text)
            self.flush()
        return len(text)

    def flush(self):
        """Learner code can call this too, so it keeps to the batches."""
        if self.is_cut or self.sent < 200 or time.monotonic() - self.last > 0.1:
            self.send_waiting()

    def send_waiting(self):
        if self.waiting:
            text = "".join(self.waiting)
            for start in range(0, len(text), PART_LIMIT):
                self.emit(kind="output", text=text[start : start + PART_LIMIT], isCut=self.is_cut)
            self.waiting.clear()
            self.sent += 1
            self.last = time.monotonic()


class Returns:
    """Remembers where the learner's functions last returned, at almost no cost in speed."""

    def __init__(self, module):
        self.last = None
        monitor = sys.monitoring
        monitor.use_tool_id(monitor.PROFILER_ID, "exercise")
        monitor.register_callback(monitor.PROFILER_ID, monitor.events.PY_RETURN, self.note)
        waiting = [c for c in module.co_consts if hasattr(c, "co_consts")]
        while waiting:
            code = waiting.pop()
            monitor.set_local_events(monitor.PROFILER_ID, code, monitor.events.PY_RETURN)
            waiting += [c for c in code.co_consts if hasattr(c, "co_consts")]

    def note(self, code, offset, value):
        self.last = (code, offset, value is None)

    def line(self):
        if self.last is None:
            return None
        code, offset, _ = self.last
        for start, end, number in code.co_lines():
            if start <= offset < end and number:
                return {"number": number, "is": "returned"}
        return None

    def lacks_value(self, test_source):
        """Whether the function gave back None although the test uses what it gives back."""
        if self.last is None:
            return False
        code, _, is_none = self.last
        if not is_none or code.co_flags & (inspect.CO_GENERATOR | inspect.CO_ASYNC_GENERATOR):
            return False
        nodes = list(ast.walk(ast.parse(test_source)))
        unused = [node.value for node in nodes if isinstance(node, ast.Expr)]
        calls = [node for node in nodes if isinstance(node, ast.Call) and node not in unused]
        return any(code.co_name in (getattr(c.func, "id", None), getattr(c.func, "attr", None)) for c in calls)

    def close(self):
        sys.monitoring.free_tool_id(sys.monitoring.PROFILER_ID)


def no_input(prompt="", /):
    raise RuntimeError("input() does not work here. Put the value in your code instead.")


def register(name, source):
    """Lets tracebacks quote the source."""
    linecache.cache[name] = (len(source), None, source.splitlines(keepends=True), name)


def own_line(error, frames):
    if isinstance(error, SyntaxError) and error.filename == CODE and error.lineno:
        return {"number": error.lineno, "is": "failed"}
    numbers = [frame.lineno for frame in frames if frame.filename == CODE]
    return {"number": numbers[-1], "is": "failed"} if numbers else None


def failed_check(source, frames):
    """The condition of the assert that failed, as it is written in the test."""
    number = next(frame.lineno for frame in reversed(frames) if frame.filename == TEST)
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Assert) and node.lineno <= number <= node.end_lineno:
            return ast.get_source_segment(source, node.test)
    return None


def replaced_builtin(error, message):
    """The built-in function that the failed line calls, if its name now stands for a value."""
    if type(error) is not TypeError or not message.endswith("object is not callable"):
        return None
    trace = error.__traceback__
    while trace.tb_next:
        trace = trace.tb_next
    frame = trace.tb_frame
    names = {**frame.f_globals, **frame.f_locals}
    called = re.findall(r"\b(\w+)\s*\(", linecache.getline(frame.f_code.co_filename, trace.tb_lineno))
    return next((n for n in called if hasattr(builtins, n) and n in names and not callable(names[n])), None)


def in_plain_words(error, message):
    """A sentence for errors whose own message does not help a beginner."""
    # Not isinstance(), which can ask the learner's own class.
    kind = type(error)
    if issubclass(kind, RecursionError):
        return "Your code keeps calling itself and never stops (RecursionError)."
    if issubclass(kind, MemoryError):
        return "Your code asked for more memory than there is here (MemoryError)."
    if issubclass(kind, SystemExit):
        return "Your code called exit(), which ends the program. Remove that call."
    if issubclass(kind, RuntimeError) and "stack switch" in message:
        return "This browser cannot pause Python, so asyncio.run() does not work here. Try the newest Chrome or Edge."
    if name := replaced_builtin(error, message):
        return f"You gave the name “{name}” to a value, so Python’s own {name}() is hidden. Choose another name for your value."
    return None


def describe(error, test_source=None, returned=None, lacks_value=False):
    """message, line and detail of an error, without the frames of this file."""
    report = traceback.TracebackException.from_exception(error)
    report.stack = traceback.StackSummary.from_list(
        [frame for frame in report.stack if frame.filename != HERE]
    )
    frames = list(report.stack)
    line = own_line(error, frames)
    message = "".join(report.format_exception_only()).strip()
    if isinstance(error, SyntaxError):
        # The lines before it only show the code.
        message = message.splitlines()[-1]
    if plain := in_plain_words(error, message):
        message = plain
    elif line is None and isinstance(error, NameError) and error.name:
        message = f"The test needs “{error.name}”, but your code does not define it."
    elif line is None:
        line = returned
        if type(error) is AssertionError:
            condition = None if error.args else failed_check(test_source, frames)
            message = f"This should be true, but is not: {condition}" if condition else message.removeprefix("AssertionError: ")
        if lacks_value:
            question = "Your function gave back None. Did you forget return?"
            message = question if "NoneType" in message else f"{message}\n{question}"
    return {
        "message": cut(message, MESSAGE_LIMIT),
        "line": line,
        "detail": cut("".join(report.format()), DETAIL_LIMIT),
    }


def sender(send_line):
    def send(**event):
        line = json.dumps(event, ensure_ascii=False)
        # Half of a pair of surrogates is not a character, so it becomes “�”.
        send_line(line.encode("utf-16", "surrogatepass").decode("utf-16", "replace"))

    return send


def run(code, tests, send_line):
    send = sender(send_line)
    printed = Printed(send)
    sys.stdout = sys.stderr = printed
    builtins.input = no_input
    learner = {"__name__": "__main__", "__builtins__": builtins}
    register(CODE, code)
    returns = None
    try:
        module = compile(code, CODE, "exec")
        returns = Returns(module)
        exec(module, learner)
    except BaseException as error:
        send(kind="problem", **describe(error))
    else:
        before = dict(learner)
        for index, source in enumerate(json.loads(tests)):
            send(kind="test", test=index)
            register(TEST, source)
            returns.last = None
            try:
                exec(compile(source, TEST, "exec"), learner)
            except BaseException as error:
                result = {"passed": False, **describe(error, source, returns.line(), returns.lacks_value(source))}
            else:
                result = {"passed": True, "message": None, "line": None, "detail": None}
            # The test ran among the learner's own names; the next one gets them as they were.
            learner.clear()
            learner.update(before)
            printed.send_waiting()
            send(kind="result", test=index, **result)
    finally:
        if returns:
            returns.close()
        printed.send_waiting()
        send(kind="done")

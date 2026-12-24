import { collect, type RunReport } from "./events";
import pythonFiles from "./python-files.json";
import { collectTrace, type Trace } from "./trace";

/** How a run ended. Only "finished" means that every test had its turn. */
export type Ending = "finished" | "time-limit" | "stopped" | "crashed";

export interface Run extends Omit<RunReport, "isDone"> {
  ending: Ending;
  passed: boolean;
  /** From the moment the code started; loading Python does not count. */
  durationMs: number;
}

export interface RecordedTrace extends Trace {
  /** "finished" also when the trace was cut. */
  ending: Ending;
}

export type Loading = { step: "downloading"; percent: number } | { step: "starting" };

export interface Runner {
  /** Waits for Python if it is still loading. Rejects if it cannot be loaded; a later run tries again. */
  run: (code: string, tests: readonly string[], onStart?: () => void) => Promise<Run>;
  /** Records what the code does during one call. The signal ends it at once, or before it starts. */
  trace: (code: string, call: string, signal: AbortSignal, onStart?: () => void) => Promise<RecordedTrace>;
  /** Ends the current run or trace at once, whatever the code is doing. */
  stop: () => void;
  close: () => void;
}

interface RunnerOptions {
  timeLimitMs: number;
  /** null once Python is ready. */
  onLoading: (loading: Loading | null) => void;
  onFailure: () => void;
}

/** Every wait has an end, so that the panel can say that Python did not come and offer to try again. */
const SILENCE_LIMIT_MS = 30_000;
const FRAME_LIMIT_MS = 15_000;
const START_LIMIT_MS = 60_000;
/** How long the frame may take to end a run before the page throws the whole frame away. */
const GRACE_MS = 1_500;

/** Starts loading Python straight away. The code runs in a sandboxed frame (docs/adr/0008). */
export function createRunner({ timeLimitMs, onLoading, onFailure }: RunnerOptions): Runner {
  const closing = new AbortController();
  let sandbox = open();
  let stopCurrent: (() => void) | undefined;
  let last: Promise<unknown> = Promise.resolve();

  function open(): Promise<Sandbox> {
    const opened = openSandbox(onLoading, closing.signal);
    opened.then(
      () => {
        if (!closing.signal.aborted) onLoading(null);
      },
      () => {
        if (!closing.signal.aborted) onFailure();
      },
    );
    return opened;
  }

  /** The sandbox, once it waits for code. */
  async function waiting(): Promise<Sandbox> {
    const current = await sandbox;
    try {
      await current.ready();
    } catch (error) {
      current.remove();
      throw error;
    }
    return current;
  }

  /** Runs something in the sandbox, after what still runs there has ended. */
  function execute(work: Work, onLine: (line: string) => void, { signal, onStart }: { signal?: AbortSignal; onStart?: (() => void) | undefined }) {
    const result = last.then(() => executeNow());
    last = result.catch(() => undefined);
    return result;

    async function executeNow(): Promise<{ ending: Ending; durationMs: number }> {
      const current = await waiting().catch(() => {
        // One new start, for a download that failed or a worker that did not come back.
        sandbox = open();
        return waiting();
      });
      closing.signal.throwIfAborted();
      signal?.throwIfAborted();
      onStart?.();

      const { isAlive, ...end } = await new Promise<{ ending: Ending; durationMs: number; isAlive: boolean }>(
        (resolve) => {
          const startedAt = performance.now();
          // The frame ends a run itself. If the code has blocked even the frame, the page takes over.
          const giveUp = (ending: Ending) => () => {
            resolve({ ending, durationMs: performance.now() - startedAt, isAlive: false });
          };
          let backstop = setTimeout(giveUp("time-limit"), timeLimitMs + GRACE_MS);
          stopCurrent = () => {
            clearTimeout(backstop);
            backstop = setTimeout(giveUp("stopped"), GRACE_MS);
            current.send({ kind: "stop" });
          };
          signal?.addEventListener("abort", stopCurrent);
          current.listen((message) => {
            if (message.kind === "line") onLine(message.line);
            if (message.kind !== "ended") return;
            clearTimeout(backstop);
            resolve({ ending: message.reason, durationMs: message.durationMs, isAlive: true });
          });
          current.send({ kind: "run", run: work, timeLimitMs });
        },
      );
      if (stopCurrent) signal?.removeEventListener("abort", stopCurrent);
      stopCurrent = undefined;
      if (!isAlive) {
        current.remove();
        if (!closing.signal.aborted) sandbox = open();
      }
      return end;
    }
  }

  async function run(code: string, tests: readonly string[], onStart?: () => void): Promise<Run> {
    const report = collect(tests.length);
    const { ending, durationMs } = await execute({ code, tests }, report.add, { onStart });
    const { isDone, ...rest } = report.current;
    // Code can end the worker early or claim to be done; without every result it did not finish.
    const isWhole = isDone && (rest.problem !== null || rest.tests.every((test) => test !== null));
    return {
      ...rest,
      ending: ending === "finished" && !isWhole ? "crashed" : ending,
      passed: ending === "finished" && isWhole && rest.tests.every((test) => test?.passed),
      durationMs,
    };
  }

  async function trace(code: string, call: string, signal: AbortSignal, onStart?: () => void): Promise<RecordedTrace> {
    const collected = collectTrace();
    let isStopping = false;
    const { ending } = await execute({ code, call }, (line) => {
      if (isStopping) return;
      collected.add(line);
      // A trace that was cut is whole, but its code can still be running.
      if (!collected.isDone) return;
      isStopping = true;
      stopCurrent?.();
    }, { signal, onStart });
    return { ...collected.trace, ending: collected.isDone ? "finished" : ending === "finished" ? "crashed" : ending };
  }

  return {
    run,
    trace,
    stop: () => stopCurrent?.(),
    close: () => {
      closing.abort();
      stopCurrent = undefined;
    },
  };
}

/** Rejects if the promise takes longer than this. */
async function within<T>(limitMs: number, promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error("Python took too long.")); }, limitMs);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

type FromFrame =
  | { kind: "opened" }
  | { kind: "ready" }
  | { kind: "broken" }
  | { kind: "line"; line: string }
  | { kind: "ended"; reason: Ending; durationMs: number };
type Work = { code: string; tests: readonly string[] } | { code: string; call: string };
type ToFrame = { kind: "stop" } | { kind: "run"; run: Work; timeLimitMs: number };

interface Sandbox {
  send: (message: ToFrame) => void;
  listen: (listener: (message: FromFrame) => void) => void;
  /** Resolves when a worker is waiting for code. */
  ready: () => Promise<void>;
  remove: () => void;
}

async function openSandbox(onLoading: RunnerOptions["onLoading"], signal: AbortSignal): Promise<Sandbox> {
  const files = await download((percent) => {
    onLoading({ step: "downloading", percent });
  }, signal);
  signal.throwIfAborted();
  onLoading({ step: "starting" });

  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.src = "/runner/frame.html";
  frame.title = "Python";
  frame.hidden = true;
  const { port1: port, port2: framePort } = new MessageChannel();
  let listener: (message: FromFrame) => void = () => undefined;
  const opened = Promise.withResolvers<undefined>();
  let ready = Promise.withResolvers<undefined>();
  const remove = () => {
    port.close();
    frame.remove();
    const closed = new Error("Python was closed.");
    opened.reject(closed);
    ready.reject(closed);
  };
  signal.addEventListener("abort", remove, { once: true });
  // Nobody may be waiting when it is closed.
  opened.promise.catch(() => undefined);
  ready.promise.catch(() => undefined);

  port.onmessage = ({ data }: MessageEvent<FromFrame>) => {
    if (data.kind === "opened") opened.resolve(undefined);
    else if (data.kind === "ready") ready.resolve(undefined);
    else if (data.kind === "broken") ready.reject(new Error("Python did not start."));
    else {
      if (data.kind === "ended") {
        ready = Promise.withResolvers();
        ready.promise.catch(() => undefined);
      }
      listener(data);
    }
  };
  const waitUntilReady = async () => {
    await within(START_LIMIT_MS, ready.promise);
  };
  frame.addEventListener("load", () => {
    // The frame's origin is opaque, so "*" is the only address that reaches it. Nothing here is secret.
    frame.contentWindow?.postMessage(files, "*", [framePort, ...Object.values(files)]);
  }, { once: true });

  document.body.append(frame);
  try {
    await within(FRAME_LIMIT_MS, opened.promise);
    await waitUntilReady();
  } catch (error) {
    remove();
    throw error;
  }
  return {
    send: (message) => {
      port.postMessage(message);
    },
    listen: (next) => {
      listener = next;
    },
    ready: waitUntilReady,
    remove,
  };
}

const roles = {
  loader: "pyodide.mjs",
  runtime: "pyodide.asm.mjs",
  wasm: "pyodide.asm.wasm",
  library: "python_stdlib.zip",
};

/** Gets Python's files, from the browser's cache after the first time. */
async function download(onPercent: (percent: number) => void, signal: AbortSignal) {
  const total = pythonFiles.files.reduce((sum, { bytes }) => sum + bytes, 0);
  // One file that fails ends the others too, so they cannot report progress after the failure.
  const failure = new AbortController();
  const either = AbortSignal.any([signal, failure.signal]);
  let received = 0;
  let percent = -1;
  let silence: ReturnType<typeof setTimeout> | undefined;
  const hearSomething = () => {
    clearTimeout(silence);
    silence = setTimeout(() => { failure.abort(); }, SILENCE_LIMIT_MS);
  };
  async function get(name: string): Promise<ArrayBuffer> {
    const response = await fetch(`/runner/pyodide-${pythonFiles.version}/${name}`, { signal: either, credentials: "omit" });
    if (!response.ok || !response.body) throw new Error(`${name} could not be loaded (${response.status}).`);
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          hearSomething();
          received += chunk.byteLength;
          const next = Math.min(100, Math.floor((received / total) * 100));
          if (next !== percent && !either.aborted) onPercent((percent = next));
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(counted).arrayBuffer();
  }
  hearSomething();
  const [loader, runtime, wasm, library] = await Promise.all([
    get(roles.loader),
    get(roles.runtime),
    get(roles.wasm),
    get(roles.library),
  ]).catch((error: unknown) => {
    failure.abort();
    throw error;
  }).finally(() => { clearTimeout(silence); });
  return { loader, runtime, wasm, library };
}

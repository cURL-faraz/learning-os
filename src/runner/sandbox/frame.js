// The sandboxed frame between the page and the learner's code. It has its own opaque origin and may
// not reach the network, so the page hands it every file. It owns the worker: one per run.
// `WORKER_SOURCE` and `HARNESS_SOURCE` are put in front of this script by scripts/runner-frame.ts.

/** More than an honest run sends; beyond it the code is flooding the page, so it is stopped. */
const LINE_LIMIT = 64 * 1024;
const LINES_LIMIT = 2_000;

/** @typedef {Record<"loader" | "runtime" | "wasm" | "library", ArrayBuffer>} Files */
/** @typedef {{ kind: "stop" } | { kind: "run", code: string, tests: string[], timeLimitMs: number }} ToFrame */

addEventListener("message", (/** @type {MessageEvent<Files>} */ { source, data, ports }) => {
  const [port] = ports;
  if (source !== parent || !port) return;
  // So the page knows that this is the sandbox, and not an error page in its place.
  port.postMessage({ kind: "opened" });
  open(port, data).catch(() => { port.postMessage({ kind: "broken" }); });
}, { once: true });

/**
 * @param {MessagePort} port
 * @param {Files} files
 */
async function open(port, files) {
  const address = (/** @type {BlobPart} */ part) => URL.createObjectURL(new Blob([part], { type: "text/javascript" }));
  const workerAddress = address(WORKER_SOURCE);
  const start = {
    loader: address(files.loader),
    runtime: address(files.runtime),
    wasm: await WebAssembly.compile(files.wasm),
    library: files.library,
    harness: HARNESS_SOURCE,
  };

  /** @type {Worker} */
  let worker;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let startedAt = 0;

  /** Ends the worker, whatever it is doing, and gets the next one ready. */
  function end(/** @type {string} */ reason) {
    clearTimeout(timer);
    worker.terminate();
    port.postMessage({ kind: "ended", reason, durationMs: performance.now() - startedAt });
    startWorker();
  }

  function startWorker() {
    let isRunning = false;
    let lines = 0;
    // Not a module: browsers refuse to start a module worker from a blob in an opaque origin.
    worker = new Worker(workerAddress);
    const current = worker;

    current.onmessage = (/** @type {MessageEvent<unknown>} */ { data }) => {
      if (current !== worker) return;
      if (!isRunning && data === "ready") port.postMessage({ kind: "ready" });
      else if (data === "finished") end("finished");
      else if (typeof data !== "string" || data.length > LINE_LIMIT || ++lines > LINES_LIMIT) end("crashed");
      else port.postMessage({ kind: "line", line: data });
    };
    current.onerror = (event) => {
      event.preventDefault();
      if (current !== worker) return;
      if (isRunning) end("crashed");
      else port.postMessage({ kind: "broken" });
    };
    port.onmessage = (/** @type {MessageEvent<ToFrame>} */ { data }) => {
      if (data.kind === "stop") {
        if (isRunning) end("stopped");
        return;
      }
      isRunning = true;
      startedAt = performance.now();
      timer = setTimeout(() => { end("time-limit"); }, data.timeLimitMs);
      current.postMessage({ code: data.code, tests: data.tests });
    };
    current.postMessage(start);
  }
  startWorker();
}

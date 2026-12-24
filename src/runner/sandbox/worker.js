/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return -- the rules do not see JSDoc casts */
// Runs Python for one run or trace of an exercise, then is thrown away. Learner code can do anything this
// worker can, so its limits come from the frame's policy (docs/adr/0008), never from this file.

/** Python may grow to this size; then it gets a MemoryError instead of taking the device's memory. */
const MEMORY_LIMIT = 512 * 1024 * 1024;
/** Never fetched: every file is already here. */
const NOWHERE = "https://python.invalid/";

/**
 * @typedef {object} Start
 * @property {string} loader address of pyodide.mjs
 * @property {string} runtime address of pyodide.asm.mjs
 * @property {WebAssembly.Module} wasm
 * @property {ArrayBuffer} library Python's standard library
 * @property {string} harness
 */
/** @typedef {NonNullable<Parameters<typeof import("pyodide").loadPyodide>[0]>} Settings */
/** @typedef {{ code: string, tests: string[] } | { code: string, call: string }} Run a run of the tests, or a trace of one call */
/** @typedef {(code: string, testsOrCall: string, send: (line: string) => void) => unknown} Call */
/** @typedef {Call & { callPromising: Call }} PythonFunction */

/** @type {(run: Run) => void} */
let onRun;
/** @type {Promise<Run>} */
const run = new Promise((resolve) => {
  onRun = resolve;
});

/**
 * @param {Start} start
 * @returns {Promise<(name: "run" | "trace") => PythonFunction>}
 */
async function startPython({ loader, runtime, wasm, library, harness }) {
  // Pyodide only knows how to fetch its files, so hand them over while it starts.
  const { fetch } = globalThis;
  const { instantiateStreaming } = WebAssembly;
  globalThis.fetch = (address) =>
    Promise.resolve(new Response(address instanceof URL && address.pathname === "/python_stdlib.zip" ? library : null));
  WebAssembly.instantiateStreaming = async (_response, imports) => {
    const env = /** @type {Record<string, (size: number) => number>} */ (imports?.["env"]);
    const grow = env["emscripten_resize_heap"];
    env["emscripten_resize_heap"] = (size) => (size >>> 0 > MEMORY_LIMIT ? 0 : (grow?.(size) ?? 0));
    return { module: wasm, instance: await WebAssembly.instantiate(wasm, imports) };
  };

  const { loadPyodide } = /** @type {typeof import("pyodide")} */ (await import(loader));
  const { default: createPyodideModule } = /** @type {{ default: NonNullable<Settings["createPyodideModule"]> }} */ (await import(runtime));
  const python = await loadPyodide({
    indexURL: NOWHERE,
    packageBaseUrl: NOWHERE,
    createPyodideModule,
    // No packages: exercises use the standard library.
    lockFileContents: {
      info: { abi_version: "2026_0", arch: "wasm32", platform: "emscripten_5_0_3", python: "3.14.2", version: "" },
      packages: {},
    },
  });
  globalThis.fetch = fetch;
  WebAssembly.instantiateStreaming = instantiateStreaming;

  python.runPython(harness, { filename: "harness.py" });
  return (name) => /** @type {PythonFunction} */ (python.runPython(name));
}

/** @param {Start} start */
async function main(start) {
  self.onmessage = (/** @type {MessageEvent<Run>} */ { data }) => {
    onRun(data);
  };
  const getFunction = await startPython(start);
  postMessage("ready");
  const asked = await run;
  const python = getFunction("call" in asked ? "trace" : "run");
  // Where the browser can pause WebAssembly, Python may wait for a promise, so asyncio.run() works.
  const call = "Suspending" in WebAssembly ? python.callPromising : python;
  await call.call(python, asked.code, "call" in asked ? asked.call : JSON.stringify(asked.tests), (line) => {
    postMessage(line);
  });
  postMessage("finished");
}

self.onmessage = (/** @type {MessageEvent<Start>} */ { data }) => {
  main(data).catch((/** @type {unknown} */ error) => {
    // Thrown outside the promise, it reaches the frame as the worker's error event.
    setTimeout(() => {
      throw error;
    });
  });
};

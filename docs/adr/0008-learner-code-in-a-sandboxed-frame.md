# 8. The learner's Python runs in a sandboxed frame with an origin of its own

Exercise code is Python that runs in the learner's browser, with Pyodide in a web worker. Pyodide gives Python everything the worker has, through `js`. A worker of the app's own origin could therefore call the app's API with the login session's cookie, read storage and reach the network. Hiding names from Python is no protection, so the browser has to draw the line.

**Boundary.** The page opens `/runner/frame.html` in `<iframe sandbox="allow-scripts">`. The frame has an opaque origin: no cookies, no storage, no access to the page. Its own policy (`sandboxPolicy` in `src/security`) also says `sandbox`, so it holds when the address is opened directly. The policy allows no connection at all: `default-src 'none'`, one inline script by hash, `blob:` scripts and workers, and WebAssembly. A worker made from a blob inherits it, and so does everything that worker makes.

**Files.** The frame cannot fetch, so the page does, and hands the files over once. The page, the frame and the worker then speak through one message channel. The page checks every line it receives, cuts it to size and shows it only as text.

**One worker per run.** Stop and the time limit end the worker. The next one is started straight away from the files already in memory, so nothing of one run is left for the next. If code blocks even the frame, the page throws the frame away and opens a new one. Python's memory stops growing at 512 MB, where it raises `MemoryError`.

**Python itself.** The four files come from the exact version of the `pyodide` npm package. npm checks the package against its published hash, and `scripts/prepare-runner.ts` checks each file against `src/runner/python-files.json` before it copies them to `public/runner`, which git ignores. They are 13.4 MB, about 6 MB on the way to the browser, public, and hold nothing private. There are no extra Python packages.

**Trace.** The step-through records a run in the same worker, with the same policy and time limit (`src/runner/sandbox/tracer.py`). It stops after 1,000 steps. It writes values down without running any of the learner's code, so no `__repr__` can fail, hang or change the run. The page checks these lines like the others. The recorder lives in the same Python as the learner's code, as the test harness does, so code can forge its own trace. It learns nothing new by that.

What this does not stop, or does only in part:

- Code can use the processor until the time limit. Workers that the code started itself end only some seconds after Stop.
- The memory limit covers Python's own memory. It stops honest mistakes, not hostile code.
- Code can forge its own test results, so a passed attempt is the learner's own claim. They would only fool themselves.
- Drafts stay on the device after logout, on purpose: there is one learner, and losing unfinished work is worse.
- Not yet tried in Safari and Firefox.

Why not a second domain: it gives the same isolation but needs another deployment. Why not run the code on a server: ADR 2 rules it out, and it would cost money and need its own sandbox.

Consequences: the app's own policy did not have to be loosened. It allows neither WebAssembly nor workers. To upgrade, change the version of the npm package and the hashes in `src/runner/python-files.json`, after comparing the files with Pyodide's GitHub release, and the `info` block in `src/runner/sandbox/worker.js`. Every new way out of a worker that browsers add needs a line in `e2e/isolation.spec.ts`.

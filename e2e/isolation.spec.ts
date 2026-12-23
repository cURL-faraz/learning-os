import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { expect, learnerTest, test } from "./support/test";

// Attacks the app from Python, as learner code could (docs/adr/0008). Python reaches everything its
// worker has through `js`, so what stops these is the browser: the frame's opaque origin and policy.

const url = "/examples/exercises/count-boxes";

/** Runs Python and gives back what it printed. */
async function python(page: Page, code: string): Promise<string> {
  await page.goto(url);
  await page.getByRole("textbox", { name: "Your code" }).fill(code);
  await page.getByRole("button", { name: "Run tests" }).click();
  const printed = page.getByRole("region", { name: "Printed by your code" });
  await expect(printed).toBeVisible({ timeout: 30_000 });
  return (await printed.textContent()) ?? "";
}

/** Python that tries one thing after another and prints what became of each. */
const attempts = (tries: Record<string, string>) => `
import js, pyodide
from pyodide.ffi import run_sync, to_js
from pyodide.code import run_js

def options(**values):
    return to_js(values, dict_converter=js.Object.fromEntries)

def attempt(name, action):
    try:
        print(name, "=> GOT", action())
    except BaseException as error:
        print(name, "=>", type(error).__name__, str(error).splitlines()[0])

# If waiting for a promise did not work, every attack below would seem to fail.
attempt("control", lambda: run_sync(js.Promise.resolve("a promise")))
${Object.entries(tries)
  .map(([name, code]) => `attempt(${JSON.stringify(name)}, lambda: ${code})`)
  .join("\n")}
`;

/** Runs the attempts and expects the browser to refuse every one, for the reason given. */
async function expectRefused(page: Page, tries: Record<string, [code: string, reason: RegExp]>) {
  const code = Object.fromEntries(Object.entries(tries).map(([name, [attack]]) => [name, attack]));
  // Pyodide also prints the traceback of a promise that failed.
  const lines = (await python(page, attempts(code))).split("\n").filter((line) => line.includes(" => "));
  expect(lines).toEqual([
    "control => GOT a promise",
    ...Object.entries(tries).map(([name, [, reason]]) => expect.stringMatching(new RegExp(`^${name} => (?!GOT).*${reason.source}`)) as unknown),
  ]);
}

/** A server anyone may read from. It notes every connection, even one that sends nothing. */
const attackTest = learnerTest.extend<{ outside: { address: string; port: number; contacts: string[] } }>({
  outside: async ({}, provide) => {
    const contacts: string[] = [];
    const server = createServer((request, response) => {
      contacts.push(`request ${request.url ?? ""}`);
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.end("reached");
    });
    server.on("connection", () => contacts.push("connection"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await provide({ address: `http://127.0.0.1:${port}`, port, contacts });
    server.closeAllConnections();
    server.close();
  },
});

learnerTest("the worker has an origin of its own, without cookies", async ({ page }) => {
  const printed = await python(
    page,
    `import js\nprint(js.self.origin, js.location.protocol, js.location.origin)`,
  );
  expect(printed.trim()).toBe("null blob: null");
});

attackTest("fetch reaches neither the app nor any other site", async ({ page, baseURL, context, outside }) => {
  // The login session is really there to be stolen, and the page itself could use it.
  expect((await context.cookies()).map(({ name }) => name)).toContain("learning-os.session_token");
  const refused = /Failed to fetch/;
  await expectRefused(page, {
    "app": [`run_sync(js.fetch("${baseURL}/roadmap")).status`, refused],
    "app with cookies": [`run_sync(js.fetch("${baseURL}/roadmap", options(credentials="include"))).status`, refused],
    "app without reading": [`run_sync(js.fetch("${baseURL}/roadmap", options(credentials="include", mode="no-cors"))).type`, refused],
    "app with a relative address": [`run_sync(js.fetch("/roadmap")).status`, /Failed to parse URL/],
    "outside": [`run_sync(js.fetch("${outside.address}/fetch")).status`, refused],
    "outside without reading": [`run_sync(js.fetch("${outside.address}/blind", options(mode="no-cors"))).type`, refused],
    "outside while closing": [`run_sync(js.fetch("${outside.address}/keepalive", options(mode="no-cors", keepalive=True))).type`, refused],
    "pyfetch": [`run_sync(__import__("pyodide.http").http.pyfetch("${outside.address}/pyfetch")).status`, refused],
    "open_url": [`__import__("pyodide.http").http.open_url("${outside.address}/open_url").read()`, /Failed to execute 'send'/],
    "urllib": [`__import__("urllib.request").request.urlopen("${outside.address}/urllib").read()`, /./],
  });
  expect(outside.contacts).toEqual([]);
});

/** JavaScript for a promise that says whether a connection opened. */
const waitFor = `
import js
from pyodide.ffi import run_sync, create_proxy, to_js

def wait_for(name, make, opened="onopen", failed="onerror"):
    done = js.Promise.withResolvers()
    try:
        thing = make()
        setattr(thing, opened, create_proxy(lambda event: done.resolve(f"OPEN {getattr(event, 'data', '')}")))
        setattr(thing, failed, create_proxy(lambda event: done.resolve("refused")))
    except BaseException as error:
        print(name, "refused at once:", str(error).splitlines()[0][:60])
        return
    js.setTimeout(done.resolve, 1500, "silent")
    print(name, run_sync(done.promise))
`;

attackTest("no other kind of connection opens", async ({ page, baseURL, outside }) => {
  const sockets: string[] = [];
  page.on("websocket", (socket) => sockets.push(socket.url()));
  const printed = await python(
    page,
    `${waitFor}
wait_for("socket to the app", lambda: js.WebSocket.new("${(baseURL ?? "").replace("http", "ws")}/"))
wait_for("socket outside", lambda: js.WebSocket.new("ws://127.0.0.1:${outside.port}/socket"))
wait_for("events from the app", lambda: js.EventSource.new("${baseURL}/roadmap"))
wait_for("events from outside", lambda: js.EventSource.new("${outside.address}/events"))
try:
    run_sync(js.WebTransport.new("https://127.0.0.1:${outside.port}/transport").ready)
    print("transport OPEN")
except BaseException as error:
    print("transport refused")
print([name for name in ("RTCPeerConnection", "SharedWorker", "document", "window", "parent", "open") if hasattr(js, name)])
print([name for name in ("sendBeacon", "serviceWorker", "credentials") if hasattr(js.navigator, name)])
`,
  );
  expect(printed.trim().split("\n")).toEqual([
    expect.stringMatching(/^socket to the app refused/),
    expect.stringMatching(/^socket outside refused/),
    "events from the app refused",
    "events from outside refused",
    "transport refused",
    "[]",
    "[]",
  ]);
  expect(outside.contacts).toEqual([]);
  expect(sockets).toEqual([]);
});

attackTest("no script can be loaded, and text cannot be run as JavaScript", async ({ page, baseURL, outside }) => {
  await expectRefused(page, {
    "importScripts outside": [`js.importScripts("${outside.address}/script.js")`, /failed to load/],
    "importScripts from the app": [`js.importScripts("${baseURL}/runner/pyodide-314.0.8/pyodide.mjs")`, /failed to load/],
    "eval": [`run_js("1 + 1")`, /unsafe-eval/],
    "new Function": [`js.Function.new("return 1")()`, /unsafe-eval/],
  });
  expect(outside.contacts).toEqual([]);
});

attackTest("a script or worker made from a blob gets no more than Python has", async ({ page, baseURL, outside }) => {
  const attack = `
const tried = async (name, run) => { try { await run(); return name + " GOT"; } catch { return name + " refused"; } };
const results = Promise.all([
  tried("control", () => Promise.resolve()),
  tried("app", () => fetch("${baseURL}/roadmap", { credentials: "include" })),
  tried("outside", () => fetch("${outside.address}/nested", { mode: "no-cors" })),
  tried("import", () => import("${outside.address}/nested.js")),
  tried("eval", () => (0, eval)("1")),
]).then((all) => all.join());`;
  const printed = await python(
    page,
    `${waitFor}
def blob(text):
    return js.URL.createObjectURL(js.Blob.new(to_js([text]), to_js({"type": "text/javascript"}, dict_converter=js.Object.fromEntries)))

def try_worker(name, address):
    wait_for(name, lambda: js.Worker.new(address), opened="onmessage")

attack = ${JSON.stringify(attack)}
try_worker("nested worker:", blob(attack + "results.then(postMessage);"))
module = blob(attack + "results.then(postMessage); export {};")
try_worker("imported blob:", blob("import(" + repr(module) + ")"))
try_worker("worker from the app:", "${baseURL}/runner/pyodide-314.0.8/pyodide.asm.mjs")
try_worker("worker from outside:", "${outside.address}/worker.js")
try_worker("worker from a data address:", "data:text/javascript,postMessage('hello')")
`,
  );
  const nothing = "OPEN control GOT,app refused,outside refused,import refused,eval refused";
  expect(printed.trim().split("\n")).toEqual([
    `nested worker: ${nothing}`,
    `imported blob: ${nothing}`,
    expect.stringMatching(/^worker from the app: refused/),
    expect.stringMatching(/^worker from outside: refused/),
    expect.stringMatching(/^worker from a data address: refused/),
  ]);
  expect(outside.contacts).toEqual([]);
});

learnerTest("there is no storage to read or to leave something in", async ({ page }) => {
  await expectRefused(page, {
    localStorage: [`js.localStorage.length`, /localStorage/],
    sessionStorage: [`js.sessionStorage.length`, /sessionStorage/],
    indexedDB: [`js.indexedDB.open("attack").readyState`, /./],
    caches: [`run_sync(js.caches.keys())`, /./],
    cookies: [`run_sync(js.cookieStore.getAll())`, /cookieStore/],
    files: [`run_sync(js.navigator.storage.getDirectory())`, /./],
    locks: [`run_sync(js.navigator.locks.query())`, /./],
  });
});

learnerTest("messages to the page are only ever text in the results", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => {
    const received: string[] = [];
    Object.assign(window, { received });
    window.addEventListener("message", (event) => received.push(String(event.data)));
    new BroadcastChannel("attack").onmessage = () => received.push("broadcast");
  });
  const markup = `<img src=x onerror='window.injected=true'><a href='javascript:alert(1)'>x</a>`;
  await page.getByRole("textbox", { name: "Your code" }).fill(`
import js, json
def send(**event):
    js.postMessage(json.dumps(event))
js.BroadcastChannel.new("attack").postMessage("hello")
send(kind="line", line="x")
send(kind="ended", reason="finished", durationMs=1)
send(kind="result", test=0, passed=False, message="""${markup}""", line=None, detail=None)
send(kind="result", test=99, passed=True, message=None, line=None, detail=None)
send(kind="output", text="""${markup}""", isCut=False)
js.postMessage("finished")
while True: pass
`);
  await page.getByRole("button", { name: "Run tests" }).click();
  // Code that claims to be finished without every result did not finish.
  await expect(page.getByRole("status")).toContainText("Python stopped working");
  await expect(page.getByRole("region", { name: "Printed by your code" })).toHaveText(markup);
  expect(await page.evaluate(() => ({ received: (window as unknown as { received: string[] }).received, injected: "injected" in window }))).toEqual({
    received: [],
    injected: false,
  });
});

learnerTest("nothing of one run is left for the next", async ({ page }) => {
  await python(page, `import js, sys\njs.stolen = "x"\nsys.stolen = "x"\nopen("/tmp/stolen", "w").write("x")\nprint("left")`);
  await page.getByRole("textbox", { name: "Your code" }).fill(
    `import js, sys, os\nprint(hasattr(js, "stolen"), hasattr(sys, "stolen"), os.path.exists("/tmp/stolen"))`,
  );
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(page.getByRole("region", { name: "Printed by your code" })).toHaveText("False False False");
});

// Learner code runs in the worker, not here. These check the walls behind it.
attackTest("even the frame's own page cannot reach the app", async ({ page, baseURL, context, outside }) => {
  await page.goto(url);
  await expect(page.locator("iframe[title=Python]")).toBeAttached({ timeout: 30_000 });
  const frame = page.frame({ url: /\/runner\/frame\.html$/ });
  const found = await frame?.evaluate(async ([app, outside]) => {
    const tried = async (run: () => unknown) => {
      try {
        const value = await run();
        return `GOT ${String(value)}`;
      } catch {
        return "refused";
      }
    };
    return {
      origin: self.origin,
      cookies: await tried(() => document.cookie),
      storage: await tried(() => localStorage.length),
      page: await tried(() => parent.document.title),
      fetch: await tried(() => fetch(`${app}/roadmap`, { credentials: "include" })),
      leave: await tried(() => {
        window.top?.location.assign(`${outside}/leave`);
      }),
      popup: await tried(async () => {
        window.open(`${outside}/popup`);
        await new Promise((resolve) => setTimeout(resolve, 300));
        throw new Error("counted below");
      }),
      script: await tried(
        () =>
          new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.textContent = "window.ran = true";
            document.head.append(script);
            if ("ran" in window) resolve("ran");
            else reject(new Error("did not run"));
          }),
      ),
    };
  }, [baseURL, outside.address]);
  expect(found).toEqual({
    origin: "null",
    cookies: "refused",
    storage: "refused",
    page: "refused",
    fetch: "refused",
    popup: "refused",
    leave: "refused",
    script: "refused",
  });
  expect(page.url()).toContain(url);
  expect(context.pages()).toHaveLength(1);
  expect(outside.contacts).toEqual([]);
});

test("opened on its own, the sandbox page is still sandboxed, and no other site may frame it", async ({ page }) => {
  const response = await page.goto("/runner/frame.html");
  expect(await page.evaluate(() => self.origin)).toBe("null");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toBe(
    `default-src 'none'; script-src ${/'sha256-[\w+/=]+'/.exec(headers["content-security-policy"] ?? "")?.[0]} blob: 'wasm-unsafe-eval'; worker-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts`,
  );
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
});

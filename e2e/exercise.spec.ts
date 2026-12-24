import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, learnerTest } from "./support/test";

const url = "/examples/exercises/count-boxes";
const right = "def full_boxes(items, size):\n    return items // size\n";

const editor = (page: Page) => page.getByRole("textbox", { name: "Your code" });
const runButton = (page: Page) => page.getByRole("button", { name: "Run tests" });
const outcome = (page: Page) => page.getByRole("status");
const events = (page: Page) => page.getByRole("list", { name: "Events" }).getByRole("listitem");

/** Replaces the code, as a paste does. */
async function write(page: Page, code: string) {
  await editor(page).fill(code);
}
async function runCode(page: Page, code: string) {
  await write(page, code);
  await runButton(page).click();
}

learnerTest("fail, use a hint, pass", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  // Screen readers hear the result only if they know its place before it is filled.
  await expect(outcome(page)).toHaveCount(1);
  await expect(outcome(page)).toBeEmpty();
  await runButton(page).click();
  await expect(outcome(page)).toContainText("1 of 3 tests pass");
  await expect(outcome(page)).toContainText("Fix this one firstleaves the rest out7 items fill 2 boxes of 3. Expected 2, but got 0");
  await expect(outcome(page)).toContainText("Your function returned on line 4.");
  await expect(page.getByText("AssertionError")).toBeHidden();
  await page.getByText("Python’s full message").click();
  await expect(page.getByText("AssertionError")).toBeVisible();

  await page.getByRole("button", { name: "Go to line 4" }).click();
  await expect(editor(page)).toBeFocused();
  await expect(page.locator("div:has(> .cm-editor)")).toHaveCSS("outline-style", "solid");
  await expect(page.locator(".cm-activeLine")).toHaveText("    return boxes");

  await page.getByRole("button", { name: "Show a hint" }).click();
  await expect(page.getByText("Dividing tells you")).toBeVisible();
  await expect(page.getByText("Python has //")).toBeHidden();
  await page.getByRole("button", { name: "Show the next hint" }).click();
  await expect(page.getByText("Python has //")).toBeVisible();
  await expect(page.getByRole("button", { name: "No more hints" })).toBeFocused();

  await runCode(page, right);
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await expect(events(page)).toHaveText(["attempt failed timed", "attempt passed timed"]);
  expect(errors).toEqual([]);
});

learnerTest("opened hints are still open after a reload", async ({ page }) => {
  await page.goto(url);
  await page.getByRole("button", { name: "Show a hint" }).click();
  await expect(page.getByText("Dividing tells you")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Dividing tells you")).toBeVisible();
  await expect(page.getByText("Python has //")).toBeHidden();
  await page.getByRole("button", { name: "Show the next hint" }).click();
  await page.reload();
  await expect(page.getByText("Python has //")).toBeVisible();
  await expect(page.getByRole("button", { name: "No more hints" })).toBeVisible();
});

learnerTest("Python is not loaded before an exercise opens", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/runner/")) loaded.push(new URL(request.url()).pathname);
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  expect(loaded).toEqual([]);
  await page.goto(url);
  await expect(page.getByText(/Getting Python ready|Starting Python/)).toBeHidden({ timeout: 30_000 });
  expect(loaded).toContain("/runner/pyodide-314.0.8/pyodide.asm.wasm");
});

learnerTest("a syntax error and an error in the code name the learner's line", async ({ page }) => {
  await page.goto(url);
  await runCode(page, "def full_boxes(items, size):\n    return (items\n");
  await expect(outcome(page)).toContainText("The tests could not start yet");
  await expect(outcome(page)).toContainText("SyntaxError: '(' was never closed");
  await expect(outcome(page)).toContainText("It stopped on line 2.");
  await runCode(page, "print('hello')\n\ndef full_boxes(items, size):\n    return itms // size\n");
  await expect(outcome(page)).toContainText("name 'itms' is not defined. Did you mean: 'items'?");
  await expect(outcome(page)).toContainText("It stopped on line 4.");
  await expect(page.getByRole("region", { name: "Printed by your code" })).toHaveText("hello");
});

learnerTest("an endless loop ends by Stop or by the time limit, and the next run works", async ({ page }) => {
  await page.goto(url);
  await runCode(page, "print('before')\nwhile True:\n    pass\n");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(outcome(page)).toContainText("Stopped");
  await expect(outcome(page)).toBeFocused();
  await expect(events(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Printed by your code" })).toHaveText("before");

  await runCode(page, "def full_boxes(items, size):\n    while items:\n        pass\n    return 0\n");
  await page.getByRole("button", { name: "Stop", exact: true }).focus();
  await expect(outcome(page)).toContainText("Still running after 10 seconds", { timeout: 20_000 });
  await expect(outcome(page)).toBeFocused();
  await expect(page.getByRole("list", { name: "Tests" }).getByRole("listitem")).toHaveText([/passes$/, /did not finish$/, /did not run$/]);
  await expect(outcome(page)).toContainText("busy with the test “leaves the rest out”");
  await expect(events(page)).toHaveText(["attempt failed timed"]);

  await runCode(page, right);
  await expect(outcome(page)).toContainText("All 3 tests pass");
});

learnerTest("code may use asyncio", async ({ page }) => {
  await page.goto(url);
  await runCode(
    page,
    `import asyncio\nasync def later(n):\n    await asyncio.sleep(0.01)\n    return n\n\ndef full_boxes(items, size):\n    return asyncio.run(later(items)) // size\n`,
  );
  await expect(outcome(page)).toContainText("All 3 tests pass");
});

/** Counts how long the page was stuck while the code ran. */
async function longestFreeze(page: Page, during: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const seen = { last: performance.now(), longest: 0 };
    Object.assign(window, { seen });
    setInterval(() => {
      const now = performance.now();
      seen.longest = Math.max(seen.longest, now - seen.last);
      seen.last = now;
    }, 20);
  });
  await during();
  return page.evaluate(() => (window as unknown as { seen: { longest: number } }).seen.longest);
}

for (const [name, code, expected] of [
  ["prints without end", "while True:\n    print('spam')\n", "Still running after 10 seconds"],
  ["calls itself without end", "def full_boxes(items, size):\n    return full_boxes(items, size)\n", "keeps calling itself"],
  ["calls itself after lifting Python's limit", "import sys\nsys.setrecursionlimit(10**9)\ndef full_boxes(i, s):\n    return [full_boxes(i, s)]\n", /keeps calling itself|more memory|Python stopped working|Still running after 10 seconds/],
  ["asks for a huge list", "x = [0] * 10**9\n", "more memory than there is here"],
  ["fills the memory", "x = []\nwhile True:\n    x.append(bytes(10_000_000))\n", "more memory than there is here"],
  ["floods the page with messages", "import js\nwhile True:\n    js.postMessage('x' * 60_000)\n", "Python stopped working"],
  ["sends one huge message", "import js\njs.postMessage('x' * 100_000_000)\n", "Python stopped working"],
  ["ends its own worker", "import js\njs.self.close()\n", /./],
] as const) {
  learnerTest(`code that ${name} does not freeze the page, and the next run works`, async ({ page }) => {
    learnerTest.setTimeout(60_000);
    await page.goto(url);
    const freeze = await longestFreeze(page, async () => {
      await runCode(page, code);
      await expect(outcome(page)).toContainText(expected, { timeout: 25_000 });
    });
    expect(freeze).toBeLessThan(1000);
    await runCode(page, right);
    await expect(outcome(page)).toContainText("All 3 tests pass", { timeout: 20_000 });
  });
}

learnerTest("the tests can be run before the editor has loaded", async ({ page }) => {
  const html = await (await page.request.get(url)).text();
  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  // Everything the page loads later, such as the editor, waits.
  await page.route("**/_next/static/**/*.js", async (route) => {
    if (!html.includes(new URL(route.request().url()).pathname)) await released;
    await route.continue();
  });
  await page.goto(url);
  await expect(page.getByText(/Getting Python ready|Starting Python/)).toBeHidden({ timeout: 30_000 });
  await runButton(page).click();
  await expect(outcome(page)).toContainText("1 of 3 tests pass");
  await expect(editor(page)).toBeHidden();
  release(undefined);
  await expect(editor(page)).toContainText("return boxes");
});

learnerTest("the draft survives a reload, and a reset can be taken back", async ({ page }) => {
  await page.goto(url);
  await write(page, right);
  await page.reload();
  await expect(editor(page)).toContainText("return items // size");
  await page.getByRole("button", { name: "Reset to starter" }).click();
  await expect(editor(page)).toContainText("return boxes");
  await page.getByRole("button", { name: "Bring my code back" }).click();
  await expect(editor(page)).toContainText("return items // size");
  await page.getByRole("button", { name: "Reset to starter" }).click();
  await page.reload();
  await expect(editor(page)).toContainText("return boxes");
  await page.getByRole("button", { name: "Bring my code back" }).click();
  await expect(editor(page)).toContainText("return items // size");
});

learnerTest("a changed starter is shown, and the earlier code can be brought back", async ({ page }) => {
  await page.goto(url);
  await page.evaluate((code) => {
    localStorage.setItem("exercise-draft:count-boxes", JSON.stringify({ starter: "pass\n", code }));
  }, right);
  await page.reload();
  await expect(editor(page)).toContainText("return boxes");
  await expect(page.getByText("This exercise has changed")).toBeVisible();
  await page.getByRole("button", { name: "Bring my code back" }).click();
  await expect(editor(page)).toContainText("return items // size");
  await expect(page.getByText("This exercise has changed")).toBeHidden();
  await page.reload();
  await expect(editor(page)).toContainText("return items // size");
});

learnerTest("code that is too long to save is said, and still runs", async ({ page }) => {
  await page.goto(url);
  await write(page, `${right}#${"x".repeat(100_000)}`);
  await expect(page.getByText("could not be saved on this device")).toBeVisible();
  await runButton(page).click();
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await write(page, right);
  await expect(page.getByText("could not be saved on this device")).toBeHidden();
});

learnerTest("an attempt that cannot be saved is not hidden, and the result still shows", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${url}#cannot-save`);
  await runCode(page, right);
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await expect.poll(() => errors).toEqual(["The attempt could not be saved."]);
  await expect(runButton(page)).toBeVisible();
});

learnerTest("much Persian text and many flushed lines can be printed", async ({ page }) => {
  await page.goto(url);
  await runCode(page, `${right}print('🎉')\nprint('سلام ' * 3000)\nfor i in range(3000):\n    print(i % 10, flush=True)\n`);
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await expect(page.getByRole("region", { name: "Printed by your code" })).toContainText("سلام سلام");
  await expect(page.getByText("There was more. Only the first part is shown.")).toBeVisible();
});

learnerTest("everything works when the browser refuses storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });
  await page.goto(url);
  await runCode(page, right);
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await expect(page.getByText("could not be saved on this device")).toBeVisible();
});

learnerTest("the solution can be opened at any time and is reported once", async ({ page }) => {
  await page.goto(url);
  await page.getByRole("tab", { name: "Solution" }).click();
  await expect(page.getByRole("tabpanel", { name: "Solution" })).toContainText("return items // size");
  await page.getByRole("tab", { name: "Description" }).click();
  await page.getByRole("tab", { name: "Solution" }).click();
  await expect(events(page)).toHaveText(["solution opened"]);
});

learnerTest("if Python cannot be loaded the panel says so, and running again tries again", async ({ page }) => {
  await page.route("**/*.wasm", (route) => route.abort());
  await page.goto(url);
  await expect(outcome(page)).toContainText("Python could not be loaded");
  await page.unroute("**/*.wasm");
  await runCode(page, right);
  await expect(outcome(page)).toContainText("All 3 tests pass");
});

learnerTest("the tests cannot be run before Python is ready, and the panel says so", async ({ page }) => {
  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/runner/frame.html", async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(url);
  await expect(page.getByText("Starting Python")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("run the tests once Python is ready")).toBeVisible();
  // Nobody knows how long starting takes, so there is no bar, and least of all a full one.
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(runButton(page)).toBeDisabled();
  await expect(runButton(page)).toHaveAccessibleDescription(/once Python is ready/);

  await write(page, right);
  await editor(page).press("ControlOrMeta+Enter");
  await expect(outcome(page)).toHaveText("Python is not ready yet, so the tests did not run.");
  await runButton(page).click({ force: true });
  await expect(runButton(page)).toBeVisible();

  release(undefined);
  await expect(runButton(page)).toBeEnabled({ timeout: 30_000 });
  // What was pressed too early is not kept.
  await expect(outcome(page)).toBeEmpty();
  await expect(events(page)).toHaveCount(0);
  await editor(page).press("ControlOrMeta+Enter");
  await expect(outcome(page)).toContainText("All 3 tests pass");
});

for (const [name, address, wait] of [
  ["a download that stands still", "**/*.wasm", "Getting Python ready"],
  ["a sandbox that never opens", "**/runner/frame.html", "Starting Python"],
] as const) {
  learnerTest(`${name} ends in a message, and running again tries again`, async ({ page }) => {
    await page.clock.install();
    await page.route(address, () => undefined);
    await page.goto(url);
    await expect(page.getByText(wait)).toBeVisible();
    // The other files are here.
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_000);
    await page.clock.runFor(61_000);
    await expect(outcome(page)).toContainText("Python could not be loaded");
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await expect(runButton(page)).toBeEnabled();
    await page.unroute(address);
    await runCode(page, right);
    await expect(outcome(page)).toContainText("All 3 tests pass", { timeout: 20_000 });
  });
}

for (const [name, address, answer] of [
  ["a sandbox that is not the sandbox", "**/runner/frame.html", { contentType: "text/html", body: "<p>Offline</p>" }],
  ["a damaged file", "**/*.wasm", { contentType: "application/wasm", body: "damaged" }],
] as const) {
  learnerTest(`${name} is noticed without a long wait`, async ({ page }) => {
    await page.route(address, (route) => route.fulfill(answer));
    await page.goto(url);
    await expect(outcome(page)).toContainText("Python could not be loaded", { timeout: 25_000 });
    await expect(runButton(page)).toBeEnabled();
  });
}

learnerTest("a press before Python is ready again does not stand above an older result", async ({ page }) => {
  await page.goto(url);
  await runCode(page, "while True:\n    pass\n");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  // The sandbox is gone, so the page opens a new one, and that one never comes.
  await page.route("**/runner/frame.html", () => undefined);
  await page.evaluate(() => { document.querySelector("iframe[title=Python]")?.remove(); });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(outcome(page)).toContainText("Stopped");
  await expect(page.getByText("Starting Python")).toBeVisible();
  await editor(page).press("ControlOrMeta+Enter");
  await expect(outcome(page)).toHaveText("Python is not ready yet, so the tests did not run.");
  await expect(page.getByRole("list", { name: "Tests" })).toHaveCount(0);
});

learnerTest("leaving while the sandbox opens leaves no timer behind", async ({ page }) => {
  await page.addInitScript(() => {
    const waiting = new Set<unknown>();
    Object.assign(window, { waiting });
    const [set, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
    window.setTimeout = ((run: () => void, ms?: number) => {
      const id = set(run, ms);
      if (ms === 15_000) waiting.add(id);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = (id) => {
      waiting.delete(id);
      clear(id);
    };
  });
  const timers = () => page.evaluate(() => (window as unknown as { waiting: Set<unknown> }).waiting.size);
  await page.route("**/runner/frame.html", () => undefined);
  await page.goto(url);
  await expect(page.getByText("Starting Python")).toBeVisible();
  // Otherwise this proves nothing.
  await expect.poll(timers).toBe(1);
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How much time do you have?");
  expect(await timers()).toBe(0);
});

learnerTest("the editor works by keyboard alone, and Escape then Tab leaves it", async ({ page }) => {
  await page.goto(url);
  await expect(runButton(page)).toBeEnabled({ timeout: 30_000 });
  await editor(page).focus();
  await page.keyboard.press("ControlOrMeta+A");
  const secondLine = () => page.locator(".cm-line").nth(1).evaluate((line) => line.textContent);
  // The editor indents the line after a colon by itself.
  await page.keyboard.type("def full_boxes(items, size):\nreturn items");
  expect(await secondLine()).toBe("    return items");
  await page.keyboard.press("Shift+Tab");
  expect(await secondLine()).toBe("return items");
  await page.keyboard.press("Home");
  await page.keyboard.press("Tab");
  expect(await secondLine()).toBe("    return items");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" // size");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(outcome(page)).toContainText("All 3 tests pass");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(runButton(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(editor(page)).toBeFocused();
});

learnerTest("the panel fits 375px and passes axe in both themes, before and after a failed run", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(url);
    await page.getByRole("tab", { name: "Solution" }).click();
    await runCode(page, `print("a long line " * 30)\n${"x = 1  # a long line of code ".repeat(8)}\n`);
    await expect(outcome(page)).toContainText("Fix this one first");
    await page.getByText("Python’s full message").click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const small = await page.locator("main button:visible, main summary:visible").evaluateAll((elements) =>
      elements.filter((element) => element.getBoundingClientRect().height < 44).map((element) => element.textContent),
    );
    expect(small).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
});

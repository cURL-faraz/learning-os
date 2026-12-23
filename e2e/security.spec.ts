import type { Page } from "@playwright/test";
import { databaseQuery, expect, learnerTest, test } from "./support/test";

test("responses carry the security headers", async ({ request }) => {
  const headers = (await request.get("/login")).headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers).not.toHaveProperty("x-powered-by");
});

learnerTest("the app runs under its own policy without a violation", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("radio", { name: "Light theme" }).check();
  await page.getByRole("button", { name: "25 minutes" }).click();
  await expect(page.getByRole("link", { name: "Start" })).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Roadmap" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice path");
  expect(errors).toEqual([]);
});

/** The policy on a script the build really emitted. A worker runs under the policy of its own file. */
async function builtScriptPolicy(page: Page): Promise<string> {
  await page.goto("/login");
  const script = await page.locator("script[src*='/_next/static/']").first().getAttribute("src");
  const response = await page.request.get(script ?? "");
  expect(response.status()).toBe(200);
  return response.headers()["content-security-policy"] ?? "";
}

test("a built worker may load its own scripts and run WebAssembly, and nothing else", async ({ page }) => {
  const policy = await builtScriptPolicy(page);
  expect(policy).toContain("default-src 'none'");

  const javascript = { contentType: "text/javascript", headers: { "content-security-policy": policy } };
  await page.route("**/_next/static/part.js", (route) => route.fulfill({ ...javascript, body: `self.part = "loaded";` }));
  await page.route("**/_next/static/probe-worker.js", (route) =>
    route.fulfill({
      ...javascript,
      // The bytes are the smallest valid WebAssembly module: magic number and version.
      body: `
        const outcome = (run) => run().then(() => "ran", () => "blocked");
        importScripts("/_next/static/part.js");
        Promise.all([
          self.part,
          outcome(() => WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))),
          outcome(async () => eval("1")),
          outcome(async () => importScripts("https://example.com/x.js")),
          outcome(() => fetch("https://example.com/")),
          outcome(() => fetch("/login")),
        ]).then(postMessage);`,
    }),
  );
  await page.route("https://example.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: "" }),
  );
  const outcome = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const probe = new Worker("/_next/static/probe-worker.js");
        probe.onmessage = ({ data }) => {
          resolve(data);
        };
        probe.onerror = () => {
          resolve("worker blocked");
        };
      }),
  );
  expect(outcome).toEqual(["loaded", "ran", "blocked", "blocked", "blocked", "ran"]);
});

test("a page may run WebAssembly; injected and foreign scripts may not run", async ({ page }) => {
  await page.route("**/probe-worker.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "content-security-policy": policy },
      // The smallest valid WebAssembly module: magic number and version.
      body: `WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
        .then(() => postMessage("ran"), (error) => postMessage(String(error)));`,
    }),
  );
  const response = await page.goto("/login");
  const policy = response?.headers()["content-security-policy"] ?? "";

  const outcome = await page.evaluate(async () => {
    const worker = await new Promise((resolve) => {
      const probe = new Worker("/probe-worker.js");
      probe.onmessage = ({ data }) => {
        resolve(data);
      };
      probe.onerror = () => {
        resolve("blocked");
      };
    });
    const blocked: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.blockedURI));
    document.body.insertAdjacentHTML("beforeend", `<img src="data:," onerror="window.injected = true">`);
    await fetch("https://example.com/").catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
    return { worker, blocked, injected: "injected" in window };
  });
  expect(outcome).toEqual({
    worker: "ran",
    blocked: expect.arrayContaining(["inline", "https://example.com/"]) as string[],
    injected: false,
  });
});

learnerTest("a screen that fails says so, and its button tries again", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) violations.push(message.text());
  });
  await databaseQuery("alter table login_account rename to login_account_away");
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Something went wrong");
  } finally {
    await databaseQuery("alter table login_account_away rename to login_account");
  }
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How much time do you have?");
  expect(violations).toEqual([]);
});

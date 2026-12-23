import { expect, learnerTest, test } from "./support/test";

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
  await page.getByRole("link", { name: "See the roadmap" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Roadmap");
  expect(errors).toEqual([]);
});

test("a WebAssembly worker may run; injected and foreign scripts may not", async ({ page }) => {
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

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, learnerTest } from "./support/test";

const url = (text = "unbelievable") => `/examples/scenes?${new URLSearchParams({ text }).toString()}`;
const field = (page: Page) => page.getByRole("textbox", { name: "Change this text" });
const tokens = (page: Page) => page.getByRole("list", { name: "Tokens" }).getByRole("button");
const total = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();

/** Scripts of half a megabyte and more. Only the tokenizer's data is that large. */
function largeScripts(page: Page) {
  const found: string[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith(".js")) return;
    void response.body().then(
      (body) => body.length > 500_000 && found.push(response.url()),
      () => undefined,
    );
  });
  return found;
}

learnerTest("typing cuts the text at once, and one space in front changes everything", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost") elsewhere.push(request.url());
  });
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await expect(page.getByText("o200k_base")).toBeVisible();
  await expect(tokens(page)).toHaveText([/un/, /bel/, /ievable/]);
  await expect(tokens(page).first()).toHaveAccessibleName(/^Token 1 ?: “un”, id \d+$/);
  const back = page.getByRole("button", { name: "Back to the start text" });
  await expect(back).toHaveAttribute("aria-disabled", "true");

  await field(page).press("Home");
  await field(page).press("Space");
  await total(page, "1 token, 13 characters");
  await expect(tokens(page)).toHaveAccessibleName(/^Token 1 ?: 1 space, “unbelievable”/);
  await expect(tokens(page).locator("svg")).toHaveCount(1);

  await back.click();
  await expect(field(page)).toHaveValue("unbelievable");
  await total(page, "3 tokens, 12 characters");
  await field(page).fill("");
  await expect(page.getByText("Type something to see its tokens.")).toBeVisible();
  expect(errors).toEqual([]);
  expect(elsewhere).toEqual([]);
});

learnerTest("a token says more when it is tapped", async ({ page }) => {
  await page.goto(url("a 👩‍🚀"));
  await expect(page.getByText(/Tap a token/)).toBeVisible();
  const part = tokens(page).filter({ hasText: /F0/ }).first();
  await part.click();
  await expect(part).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/It holds only \d of the 4 bytes of \u2068👩/)).toBeVisible();
  await expect(page.locator("section")).not.toContainText("\ufffd");
  await field(page).press("End");
  await field(page).press("a");
  await expect(page.getByText(/Tap a token/)).toBeVisible();
});

learnerTest("the merges of a piece go forward and back, with the keyboard only", async ({ page }) => {
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await field(page).focus();
  for (let press = 0; press < 5; press++) await page.keyboard.press("Tab");
  const open = page.getByRole("button", { name: "See how it was cut" });
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("0 of 9 merges")).toBeVisible();
  const drawing = page.getByRole("img", { name: /block/ });
  await expect(drawing).toHaveAccessibleName(/^12 blocks: “u”; “n”/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("group", { name: "Drawing" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 of 9 merges")).toBeVisible();
  await expect(page.getByText("Joined: “le” is token 282.")).toBeVisible();
  await expect(drawing).toHaveAccessibleName(/^11 blocks/);
  for (let press = 0; press < 12; press++) await page.keyboard.press("Enter");
  await expect(page.getByText("9 of 9 merges")).toBeVisible();
  await expect(drawing).toHaveAccessibleName("3 blocks: “un”; “bel”; “ievable”");
  await expect(page.getByRole("button", { name: "Next merge" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(page.getByText("8 of 9 merges")).toBeVisible();
});

learnerTest("the keyboard can pass a long row of tokens in one go", async ({ page }) => {
  await page.goto(url("one two three four five six seven eight nine ten eleven twelve thirteen"));
  await total(page, "13 tokens, 71 characters");
  await field(page).focus();
  for (let press = 0; press < 2; press++) await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip the tokens" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "See how it was cut" })).toBeFocused();
});

learnerTest("the arrow keys are left to the lesson", async ({ page }) => {
  await page.goto(url());
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await page.getByRole("button", { name: "Next merge" }).click();
  await page.evaluate(() => {
    const used: boolean[] = [];
    Object.assign(window, { used });
    window.addEventListener("keydown", (event) => used.push(event.defaultPrevented));
  });
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("1 of 9 merges")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { used: boolean[] }).used)).toEqual([false]);
});

learnerTest("Persian tokens run from right to left, and so do their merges", async ({ page }) => {
  await page.goto(url("سلام دنیا، من یاد می‌گیرم"));
  await expect(tokens(page).nth(1)).toBeVisible();
  const [first, second] = [await tokens(page).nth(0).boundingBox(), await tokens(page).nth(1).boundingBox()];
  expect(first?.x).toBeGreaterThan(second?.x ?? Infinity);
  expect(first?.y).toBe(second?.y);
  expect(await field(page).evaluate((element) => getComputedStyle(element).direction)).toBe("rtl");
  await tokens(page).nth(0).click();
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await expect(page.getByText(/Each byte starts alone/)).toBeVisible();
});

learnerTest("a long text is cut in part, says so, and keeps the page in shape", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(url("Every word counts. ".repeat(20)));
  await expect(tokens(page).first()).toBeVisible();
  const started = Date.now();
  await field(page).fill("Every word counts, and 👋🏽 too. ".repeat(4000));
  await expect(page.getByText(/^This text is long, so only its first \d+ characters are cut here/)).toBeVisible();
  expect(Date.now() - started).toBeLessThan(3000);
  expect((await page.getByRole("list", { name: "Tokens" }).boundingBox())?.height).toBeLessThan(450);
  await field(page).fill("x".repeat(900));
  await expect(page.getByText(/900 characters/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const text of ["unbelievable", " unbelievable", "سلام دنیا", "https://example.com/a/very/long/address?with=parameters", "-".repeat(300)]) {
  learnerTest(`at 375px nothing scrolls sideways with ${text.slice(0, 24)}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url(text));
    await page.getByRole("button", { name: "See how it was cut" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

learnerTest("the scene passes axe in both themes, and reduced motion stops the sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(url("Hi 👋🏽\tunbelievable\n"));
    await tokens(page).first().click();
    await page.getByRole("button", { name: "See how it was cut" }).click();
    await page.getByRole("button", { name: "Next merge" }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  const duration = await page.getByRole("group", { name: "Drawing" }).locator("svg > g").first().evaluate((item) => getComputedStyle(item).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});

learnerTest("the tokenizer's data comes only with the scene, and can be asked for again", async ({ page }) => {
  const large = largeScripts(page);
  for (const other of ["/", "/roadmap", "/examples/boards/agent-loop"]) {
    await page.goto(other);
    await page.waitForLoadState("networkidle");
  }
  expect(large).toEqual([]);
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await expect.poll(() => large.length).toBe(1);

  const data = large[0] ?? "";
  expect(new URL(data).hostname).toBe("localhost");
  await page.route(data, (route) => route.abort());
  await page.goto(url());
  const message = page.getByText("The tokenizer did not load. Check your connection, then try again.");
  await expect(message).toBeVisible();
  await page.unroute(data);
  await page.getByRole("button", { name: "Try again" }).click();
  await total(page, "3 tokens, 12 characters");
  await expect(message).toBeHidden();
});

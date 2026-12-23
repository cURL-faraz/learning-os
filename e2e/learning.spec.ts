import type { Page } from "@playwright/test";
import { databaseQuery, expect, learnerTest as test } from "./support/test";

const start = (page: Page) => page.getByRole("link", { name: "Start", exact: true });
const resume = (page: Page) => page.getByRole("link", { name: "Resume", exact: true });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
/** The node's own row on the path, whichever way it is described. */
const node = (page: Page, name: string | RegExp) => page.getByRole("listitem").getByRole("button", { name });

test("choose time, start, come back, resume at the same step", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page)).toHaveText("How much time do you have?");
  await page.getByRole("button", { name: "25 minutes" }).click();
  await expect(heading(page)).toHaveText("How does a queue work?");
  await expect(page.getByText("It is next on your roadmap and fits in 25 minutes.")).toBeVisible();
  await start(page).click();

  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  const saved = () => page.waitForResponse((response) => response.request().method() === "POST");
  for (const step of [2, 3]) {
    const answer = saved();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText(`Step ${step} of 5`)).toBeVisible();
    await answer;
  }

  // With the browser's own button, which would show an old copy if there was one.
  await page.goBack();
  await expect(page.getByText("6 minutes, steps 3 to 5 of 5")).toBeVisible();
  await page.reload();
  await resume(page).click();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
  await expect(page.getByText("The same idea in Persian")).toBeVisible();
});

test("the time choice is remembered, and changing it keeps the place", async ({ page }) => {
  await page.goto("/lessons/how-queues-work");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Step 2 of 5")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await page.getByRole("button", { name: "50 minutes" }).click();
  await expect(resume(page)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("You have 50 minutes today.")).toBeVisible();

  await page.getByText("Change time").click();
  await page.getByRole("button", { name: "10 min" }).click();
  await expect(page.getByText("You have 10 minutes today.")).toBeVisible();
  await expect(page.getByRole("button", { name: "10 min" })).toBeHidden();
  await expect(page.getByText("steps 2 to 5 of 5")).toBeVisible();

  // The next day asks again.
  await databaseQuery("update learner_choice set minutes_day = minutes_day - 1");
  await page.goto("/");
  await expect(heading(page)).toHaveText("How much time do you have?");
});

test.describe("far from UTC", () => {
  // Always another date than in New York.
  test.use({ timezoneId: "Pacific/Kiritimati" });

  test("the day is the one where the learner is", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "25 minutes" }).click();
    await expect(start(page)).toBeVisible();
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Pacific/Kiritimati" });
    expect(await databaseQuery("select minutes_day::text as day from learner_choice")).toEqual([{ day: today }]);
  });
});

test("a finished node counts in both roadmaps, and says so in words", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, reached_end_at, done_at) select id, 'how-queues-work', '{a}', now(), now() from learner",
  );
  await page.goto("/roadmap");
  await expect(page.getByText("1 of 2", { exact: true }).first()).toBeVisible();
  await expect(node(page, "Queues Done")).toBeVisible();
  await expect(node(page, "You are here Stacks Coming")).toHaveAttribute("aria-current", "step");
  await page.getByRole("link", { name: "The long path" }).click();
  await expect(page.getByText("1 of 45", { exact: true })).toBeVisible();
  await expect(node(page, "Queues Done")).toBeVisible();

  await page.goto("/");
  await expect(heading(page)).toHaveText("You are up to date");
});

test("Deep shows every node, and the choice stays", async ({ page }) => {
  await page.goto("/roadmap?show=the-long-path");
  await expect(page.getByText("0 of 45", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Deep" }).click();
  await expect(page.getByText("0 of 127", { exact: true })).toBeVisible();
  await page.goto("/roadmap?show=the-long-path");
  await expect(page.getByRole("button", { name: "Deep" })).toHaveAttribute("aria-pressed", "true");
  // Six layers, of which only the one the learner is in is open.
  const layers = page.locator("main ol[role=list] > li:has(> details)");
  await expect(layers).toHaveCount(6);
  await expect(page.locator("main ol > li > details[open]")).toHaveCount(1);
  await expect(page.locator("main ol ol[role=list] > li > button")).toHaveCount(127);
});

test("the panel follows the keyboard, and Escape goes back to the path", async ({ page }) => {
  await page.goto("/roadmap");
  const panel = page.getByRole("complementary");
  await expect(panel.getByRole("heading", { name: "Queues" })).toBeVisible();
  await expect(panel.getByText("40%")).toBeVisible();
  await expect(panel.getByText("job postings")).toBeVisible();
  await expect(panel.getByText("5 steps, 1 scene, 1 board, 1 exercise and 3 questions")).toBeVisible();
  await expect(start(page)).toHaveAttribute("href", "/lessons/how-queues-work");

  await node(page, /^Stacks/).focus();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "Stacks" })).toBeFocused();
  await expect(panel.getByText("not written yet")).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(node(page, /^Stacks/)).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a node opens a sheet from the bottom", async ({ page }) => {
    await page.goto("/roadmap");
    await expect(start(page)).toBeInViewport();
    await node(page, /Queues/).tap();
    const sheet = page.getByRole("dialog", { name: "Queues" });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(812);
    await sheet.getByRole("button", { name: "Close" }).tap();
    await expect(sheet).toBeHidden();
    await expect(node(page, /Queues/)).toBeFocused();
  });

  test("127 nodes answer quickly on a slow phone", async ({ page }) => {
    await databaseQuery("insert into learner_choice (learner_id, depth) select id, 'deep' from learner");
    const browser = await page.context().newCDPSession(page);
    await browser.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("/roadmap?show=the-long-path");
    // The first layer is open already.
    const [, ...folded] = await page.locator("main ol > li > details > summary").all();
    for (const layer of folded) await layer.click();
    await page.getByText("Sample topic number 124").scrollIntoViewIfNeeded();
    const opened = await page.evaluate(async () => {
      const started = performance.now();
      document.getElementById("node-topic-124")?.click();
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      return performance.now() - started;
    });
    await expect(page.getByRole("dialog", { name: "Sample topic number 124" })).toBeVisible();
    // Generous, as CI machines vary a lot. Locally it is about a tenth of this.
    expect(opened).toBeLessThan(1000);
  });
});

test("a lesson that does not exist is not found", async ({ page }) => {
  expect((await page.goto("/lessons/nope"))?.status()).toBe(404);
});

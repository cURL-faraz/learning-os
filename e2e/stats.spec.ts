import type { Page } from "@playwright/test";
import { answerFixtureQuestions, databaseQuery, expect, learnerTest as test, studiedForAYear, withVaultFiles, yearOfLessons } from "./support/test";

const minutes = () => databaseQuery("select kind, minutes from study_time order by kind");
/** Lets time pass in the page, with the learner doing something every so often. */
async function study(page: Page, seconds: number) {
  for (let passed = 0; passed < seconds; passed += 30) {
    await page.mouse.move(100 + passed, 200);
    await page.clock.runFor(30_000);
  }
}

test("a minute in a lesson and in Review is counted, and Stats shows it", async ({ page }) => {
  await page.clock.install();
  await page.goto("/lessons/how-queues-work");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await study(page, 90);
  await expect.poll(minutes).toEqual([{ kind: "lesson", minutes: 1 }]);
  // Half a minute was left over, and goes on in Review. For the server, a minute has to pass as well.
  await databaseQuery("update study_clock set counted_until = counted_until - interval '1 minute'");
  await answerFixtureQuestions();
  await page.getByRole("link", { name: "Learning OS" }).click();
  await page.getByRole("link", { name: "Go to Review" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Review" })).toBeVisible();
  await study(page, 60);
  await expect.poll(minutes).toEqual([{ kind: "lesson", minutes: 1 }, { kind: "review", minutes: 1 }]);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Stats" }).click();
  await expect(page.getByText("This week: 2 minutes, 1 in lessons and 1 in Review.")).toBeVisible();
});

test("a page without a connection goes on, and the minute is lost, not added later", async ({ page, context }) => {
  await page.clock.install();
  await page.goto("/lessons/how-queues-work");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.setOffline(true);
  const failed = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/study-time"));
  await study(page, 60);
  await failed;
  await context.setOffline(false);
  await study(page, 60);
  await expect.poll(minutes).toEqual([{ kind: "lesson", minutes: 1 }]);
});

test("the learner goes from a weak topic to its questions with the keyboard", async ({ page }) => {
  await databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() from learner");
  await answerFixtureQuestions();
  await databaseQuery("update question_answer set result = 'not-yet' where question_id = 'queue-fair'");
  await page.goto("/stats");
  await expect(page.getByText("“Queues” is worth another look.")).toBeVisible();
  await expect(page.getByText("1 Got it and 2 Not yet in the last 3 answers.")).toBeVisible();
  await page.locator("#main").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Go to its questions", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/review#lesson-how-queues-work-0$/);
  await expect(page.locator("#lesson-how-queues-work-0")).toBeInViewport();
});

test("a year of data stays calm and quick, and the rest of a level opens", async ({ page }) => {
  await withVaultFiles(page, yearOfLessons, async () => {
    await studiedForAYear();
    await page.goto("/stats");
    const strong = page.getByRole("region", { name: "Strong" });
    await expect(strong.getByRole("listitem")).toHaveCount(3);
    await strong.getByText(/more: Strong$/).press("Enter");
    expect(await strong.getByRole("listitem").count()).toBeGreaterThan(3);
    await expect(page.getByRole("region", { name: "Study time" }).getByRole("listitem")).toHaveCount(12);
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const started = Date.now();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Study time" })).toBeVisible();
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

import type { Page } from "@playwright/test";
import { answeredWeeksAgo, databaseQuery, expect, learnerTest as test, manyQuestions, withVaultFiles } from "./support/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const cards = (page: Page) => page.getByRole("region", { name: /^Which one is right/ });
const done = "insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() from learner";
const gotIt = (interval: string) =>
  `insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result, answered_at)
   select id, 'how-queues-work', 'queue-order', '{queues}', '["The one who came first"]', 'got-it', now() - interval '${interval}' from learner`;

test("a question that was right comes back when it is due, and goes again once it is right", async ({ page }) => {
  await databaseQuery(done);
  await databaseQuery(gotIt("1 minute"));
  await page.goto("/");
  await expect(heading(page)).toHaveText("You are up to date");
  await expect(page.getByText(/The next question comes back (tomorrow|on \w+)\./)).toBeVisible();

  await databaseQuery("update question_answer set answered_at = now() - interval '9 days'");
  await page.reload();
  await expect(heading(page)).toHaveText("Time to review");
  await expect(page.getByText("1 question, about 1 minute")).toBeVisible();
  await page.getByRole("link", { name: "Start" }).click();
  await expect(page.getByText("1 question to review.")).toBeVisible();
  await page.getByRole("radio", { name: "The one who came first" }).check();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("This one is off your list.")).toBeVisible();
  await expect(page.getByText("Nothing left to review.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(heading(page)).toHaveText("You are up to date");
});

test("after weeks away a small portion comes first, and the keyboard goes on to more", async ({ page }) => {
  await withVaultFiles(page, manyQuestions, async () => {
    await answeredWeeksAgo();
    await page.goto("/");
    await expect(page.getByText("10 questions, about 10 minutes")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/34|24/);
    await page.getByRole("link", { name: "Start" }).click();
    await expect(page.getByText("10 questions for now.")).toBeVisible();
    // The longest ago is the most likely forgotten.
    await expect(cards(page)).toHaveCount(10);
    await expect(cards(page).first()).toContainText("in sample 34?");
    await expect(page.getByText("This is a good place to stop.")).toBeVisible();

    await page.getByRole("button", { name: "Go on" }).press("Enter");
    await expect(cards(page)).toHaveCount(20);
    await expect(page.getByRole("heading", { name: "Many small things" }).nth(1)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(cards(page).nth(10).getByRole("radio").first()).toBeFocused();
    await page.getByRole("button", { name: "Go on" }).press("Enter");
    await page.getByRole("button", { name: "Go on" }).press("Enter");
    await expect(cards(page)).toHaveCount(34);
    await expect(page.getByRole("button", { name: "Go on" })).toHaveCount(0);
    await expect(page.getByText("34 questions to review.")).toBeVisible();
  });
});

/** Answers the first of these cards that is still open. */
async function answerNext(page: Page, option: string) {
  const open = cards(page).filter({ has: page.getByRole("button", { name: "Check" }) }).first();
  await open.getByRole("radio", { name: option }).check();
  const before = await page.getByText(/^This one (is off|stays on) your list/).count();
  await open.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText(/^This one (is off|stays on) your list/)).toHaveCount(before + 1);
}

test("a day has one portion: stopping early leaves the rest of it, and after it Today is calm", async ({ page }) => {
  await withVaultFiles(page, manyQuestions, async () => {
    await answeredWeeksAgo();
    await page.goto("/");
    await page.getByRole("link", { name: "Start" }).click();
    for (let index = 0; index < 3; index++) await answerNext(page, "this one");
    await page.getByRole("link", { name: "Go to Today" }).click();
    await expect(page.getByText("7 questions, about 7 minutes")).toBeVisible();
    await page.getByRole("link", { name: "Start" }).click();
    await expect(page.getByText("7 questions for now.")).toBeVisible();
    for (let index = 0; index < 7; index++) await answerNext(page, index ? "this one" : "that one");
    await page.getByRole("link", { name: "Go to Today" }).click();
    await expect(heading(page)).toHaveText("Done for today");
    await expect(page.getByText("What is left to review can wait.")).toBeVisible();
    await expect(page.getByText("More than 10 questions")).toBeVisible();
    // Who wants more finds it.
    await page.getByRole("link", { name: "Go to Review" }).click();
    await expect(page.getByText("10 questions for now.")).toBeVisible();
  });
});

test("one question answered Not yet does not come back as the main thing on the same day", async ({ page }) => {
  await databaseQuery(done);
  await databaseQuery(gotIt("9 days"));
  await page.goto("/review");
  await page.getByRole("radio", { name: "The one who came last" }).check();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("This one stays on your list for another time.")).toBeVisible();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(heading(page)).toHaveText("Done for today");
  await expect(page.getByText("1 question", { exact: true })).toBeVisible();
});

test.describe("far from UTC", () => {
  test.use({ timezoneId: "Pacific/Kiritimati" });

  test("a question is due when the day comes where the learner is", async ({ page }) => {
    await databaseQuery(done);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // The start of today there, less a minute: two days of waiting count from yesterday.
    const local = "date_trunc('day', now() at time zone 'Pacific/Kiritimati') at time zone 'Pacific/Kiritimati'";
    await databaseQuery(gotIt("0"));
    await databaseQuery(`update question_answer set answered_at = ${local} - interval '24 hours 1 minute'`);
    await page.reload();
    await expect(heading(page)).toHaveText("Time to review");
    await databaseQuery(`update question_answer set answered_at = ${local} - interval '1 minute'`);
    await page.reload();
    await expect(page.getByText("The next question comes back tomorrow.")).toBeVisible();
  });
});

for (const [name, fail] of [["offline", null], ["with a server that fails", 500]] as const) {
  test(`coming back on another day ${name} leaves the page as it is, and shows the new day once it can`, async ({ page, context }) => {
    await databaseQuery(done);
    await databaseQuery(gotIt("9 days"));
    await page.goto("/review");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "The one who came last" }).check();
    if (fail) await page.route("**/*", (route) => route.fulfill({ status: fail, contentType: "text/plain", body: "Raw error text" }));
    else await context.setOffline(true);
    await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
    const asked = page.waitForEvent("request");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await asked;
    await page.waitForTimeout(1_000);
    await expect(heading(page)).toHaveText("Review");
    await expect(page.getByRole("radio", { name: "The one who came last" })).toBeChecked();

    await databaseQuery(`insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result, answered_at)
      select id, 'how-queues-work', 'queue-fair', '{queues}', '["Mine"]', 'partly', now() - interval '3 days' from learner`);
    if (fail) await page.unroute("**/*");
    else await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("2 questions to review.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "The one who came last" })).toBeChecked();
  });
}

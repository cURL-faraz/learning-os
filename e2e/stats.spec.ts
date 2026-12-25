import type { Page } from "@playwright/test";
import { addQuiz, answeredWeeksAgo, answerFixtureQuestions, databaseQuery, expect, learnerTest as test, manyQuestions, studiedForAYear, withVaultFiles, yearOfLessons } from "./support/test";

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

test("a minute in a quiz and in an interview is counted, and none on the pages that only offer one", async ({ page }) => {
  await databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() from learner");
  await page.clock.install();
  for (const address of ["/interview", "/quiz", "/quiz/earlier"]) {
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await study(page, 90);
  }
  expect(await minutes()).toEqual([]);
  await addQuiz();
  await page.goto("/quiz");
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await study(page, 90);
  await expect.poll(minutes).toEqual([{ kind: "quiz", minutes: 1 }]);
  await databaseQuery("update study_clock set counted_until = counted_until - interval '1 minute'");
  await page.goto("/interview");
  await page.getByRole("button", { name: "10 minutes" }).click();
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await study(page, 90);
  await expect.poll(minutes).toEqual([{ kind: "interview", minutes: 1 }, { kind: "quiz", minutes: 1 }]);
  await page.goto("/stats");
  await expect(page.getByText("This week: 2 minutes, 1 in quizzes and 1 in interviews.")).toBeVisible();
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
  await databaseQuery("update question_answer set answered_at = now() - interval '2 days', result = case question_id when 'queue-fair' then 'not-yet' else result end");
  await page.goto("/stats");
  await expect(page.getByText("“How does a queue work?” is worth another look.")).toBeVisible();
  await expect(page.getByText("1 Got it and 2 Not yet in the last 3 answers.")).toBeVisible();
  await page.locator("#main").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Go to its questions", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/review\?topic=queues#question-queue-/);
  await expect(page.locator("[id^=question-queue-]").first()).toBeInViewport();
});

test("the button lands on the questions of the topic, also when they are in the last portion of Review", async ({ page }) => {
  await withVaultFiles(page, manyQuestions, async () => {
    await answeredWeeksAgo();
    await answerFixtureQuestions();
    // 34 questions were last seen weeks ago, and were not right. The weak topic was seen yesterday, so it comes last.
    await databaseQuery("update question_answer set result = 'not-yet', response = '[\"that one\"]' where lesson_id = 'sample-many'");
    await databaseQuery("update question_answer set result = 'not-yet', answered_at = now() - interval '1 day' where lesson_id = 'how-queues-work'");
    await databaseQuery(`update question_answer set response = '["The one who came last"]' where question_id = 'queue-order'`);
    const questions = page.locator("[id^=question-]");
    const ofTopic = page.locator("[id^=question-queue-]");
    await page.goto("/review");
    await expect(questions).toHaveCount(10);
    await expect(ofTopic).toHaveCount(0);

    await page.goto("/stats");
    await expect(page.getByText("“How does a queue work?” is worth another look.")).toBeVisible();
    await page.getByRole("link", { name: "Go to its questions", exact: true }).click();
    await expect(ofTopic).toHaveCount(3);
    await expect(questions).toHaveCount(3);
    await expect(ofTopic.first()).toBeInViewport();
    await page.reload();
    await expect(ofTopic).toHaveCount(3);
    await page.getByRole("button", { name: "Go on" }).click();
    await expect(questions).toHaveCount(13);
  });
});

test("a page of another website cannot add a minute", async ({ page, context }) => {
  await page.goto("/stats");
  const other = "http://other.localhost:3123";
  const sent = await page.evaluate(async () => (await fetch("/api/study-time", { method: "POST", body: JSON.stringify({ id: crypto.randomUUID(), kind: "lesson" }) })).status);
  expect(sent).toBe(204);
  await databaseQuery("delete from study_time");
  await databaseQuery("delete from study_clock");
  const cookies = (await context.cookies()).map(({ name, value }) => `${name}=${value}`).join("; ");
  const response = await page.request.post("/api/study-time", { headers: { origin: other, cookie: cookies }, data: { id: crypto.randomUUID(), kind: "lesson" } });
  expect(response.status()).toBe(403);
  expect(await minutes()).toEqual([]);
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

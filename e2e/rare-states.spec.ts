import type { Page } from "@playwright/test";
import { addQuiz, answerFixtureQuestions, databaseQuery, doneBefore, expect, learnerTest as test, screenChecker } from "./support/test";

// States of a quiz and an interview that a learner seldom sees, and Today with each of them.

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const words = (page: Page) => page.getByRole("textbox");
const done = "insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() - interval '20 days' from learner";
const letPass = (interval: string) => databaseQuery(`update interview set began_at = began_at - interval '${interval}'`);
const failed = /That could not be saved|That did not get through/;

for (const [name, width, height] of [["phone", 375, 812], ["desktop", 1280, 800]] as const) {
  test(`rare states of an interview fit and pass axe on a ${name}, in both themes`, async ({ page, context }) => {
    test.slow();
    const check = await screenChecker(page, name, width, height);
    await databaseQuery(done);
    await page.goto("/interview");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await button(page, "Hide the time").click();
    await check("interview-time-hidden");
    await words(page).fill("Everyone waits for their turn");
    await context.setOffline(true);
    await button(page, "Next question").click();
    await expect(page.getByText(failed)).toBeVisible();
    await check("interview-save-failed");
    await button(page, "End early").click();
    await button(page, "End it now").click();
    await expect(button(page, "Try again").first()).toBeVisible();
    await expect(page.getByText(failed)).toBeVisible();
    await check("interview-end-failed");
    await context.setOffline(false);
    // Another tab gives another answer to the same question.
    const other = await context.newPage();
    await other.goto("/interview");
    await words(other).fill("Another answer, given in another tab");
    await button(other, "Next question").click();
    await expect(other.getByText("Question 2 of 3")).toBeVisible();
    await words(page).fill("Everyone waits for their turn, and nobody can push in");
    await page.getByRole("button", { name: /Try again|Next question/ }).first().click();
    await expect(page.getByText("Question 2 of 3")).toBeVisible();
    await other.close();
    await expect(page.getByRole("heading", { name: "Words you did not save" })).toBeVisible();
    await check("interview-words-left");

    // It ends by itself after a day, with one answer given.
    await letPass("2 days");
    await page.goto("/");
    await expect(page.getByText("Your mock interview has an answer to compare")).toBeVisible();
    await check("today-interview-ended");
    await page.getByRole("link", { name: "Compare", exact: true }).click();
    await expect(page.getByText("Answer 1 of 1")).toBeVisible();
    await check("interview-ended-by-itself");
    await button(page, "Compare").click();
    await context.setOffline(true);
    await button(page, "Got it").click();
    await expect(page.getByRole("status").filter({ hasText: /./ }).last()).toBeVisible();
    await check("interview-compare-failed");
    await context.setOffline(false);

    // The words were only typed when it ended.
    await databaseQuery("delete from interview");
    await page.goto("/interview");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await words(page).fill("Typed, and then left");
    await letPass("2 days");
    await page.reload();
    await expect(page.getByText("This interview has ended. You can still finish this answer.")).toBeVisible();
    await check("interview-ended-with-words");
    await page.goto("/interview");
    await expect(page.getByRole("link", { name: "Finish this answer" })).toBeVisible();
    await check("interview-words-of-an-old-one");

    // All was answered today.
    await databaseQuery("delete from interview");
    await answerFixtureQuestions();
    await page.goto("/interview");
    await expect(page.getByText(/^It needs 3 questions, and none is ready\..* Tomorrow there are enough\.$/)).toBeVisible();
    await check("interview-enough-tomorrow");
    await page.goto("/quiz");
    await expect(page.getByText("Tomorrow there are enough.")).toBeVisible();
    await check("quiz-enough-tomorrow");
  });

  test(`rare states of a quiz and the row on Today fit and pass axe on a ${name}, in both themes`, async ({ page, context }) => {
    test.slow();
    const check = await screenChecker(page, name, width, height);
    // Before any lesson is done.
    await addQuiz();
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Quiz" }).getByRole("link", { name: "Take the quiz" })).toBeVisible();
    await check("today-quiz-before-lessons");
    await page.goto("/stats");
    await expect(page.locator("main").getByRole("link", { name: "Take the quiz" })).toBeVisible();
    await check("stats-quiz-before-lessons");
    await databaseQuery("delete from quiz");
    await doneBefore();
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Quiz and mock interview" })).toBeVisible();
    await check("today-plain-link");
    await databaseQuery("delete from lesson_progress");
    await databaseQuery(done);
    await page.goto("/");
    await expect(page.getByText("The app can make a quiz of 3 questions")).toBeVisible();
    await check("today-can-make");
    await page.goto("/interview");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await addQuiz();
    await databaseQuery("update lesson_progress set lesson_id = 'an-earlier-lesson'");
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Quiz and mock interview" }).getByRole("link")).toHaveText(["Go on", "Take the quiz"]);
    await check("today-both");

    await page.goto("/quiz");
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await page.getByLabel("In a heap").check();
    await context.setOffline(true);
    await button(page, "Check").click();
    await expect(button(page, "Try again")).toBeVisible();
    await check("quiz-save-failed");
    await context.setOffline(false);
    await databaseQuery("delete from interview");
    await databaseQuery("update quiz set opened_at = now(), finished_at = now()");
    await page.goto("/quiz");
    await expect(page.getByText("You finished a quiz today, and one a day is enough.")).toBeVisible();
    await check("quiz-finished-today");
  });
}

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { addQuiz, databaseQuery, expect, learnerTest as test } from "./support/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const question = (page: Page, name: string) => page.getByRole("region", { name });
const [first, second, third] = ["How do people wait at a till?", "Which ways keep the order?", "Why does nobody push in?"];
const next = (page: Page) => page.getByRole("button", { name: "Next question" });
const secrets = ["Hidden words", "Secret model"];

async function pick(page: Page, prompt: string, options: string[]) {
  for (const option of options) await question(page, prompt).getByLabel(option).check();
  await question(page, prompt).getByRole("button", { name: "Check" }).click();
}
const savedAnswers = () => databaseQuery("select question_id, result from question_answer order by question_id");
const isOpened = () => databaseQuery("select 1 from quiz where opened_at is not null");
/** Everything the server sends to this page from now on. */
function listen(page: Page): string[] {
  const sent: string[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script" || response.request().resourceType() === "stylesheet") return;
    void response.text().then((text) => sent.push(text), () => undefined);
  });
  return sent;
}

test("take a quiz with the keyboard: one question at a time, its result, why, the lesson, and how it went", async ({ page }) => {
  const { id, day } = await addQuiz();
  await page.goto("/");
  const row = page.getByRole("region", { name: "Quiz" });
  await expect(row).toContainText("3 questions");
  await row.getByRole("link", { name: "Take the quiz" }).click();
  await expect(page).toHaveURL(`/quiz/${id}`);
  await expect(heading(page)).toHaveText("Standing in line");
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await expect(question(page, second)).toHaveCount(0);

  await question(page, first).getByLabel("In a heap").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(question(page, first).getByText("Not quite")).toBeVisible();
  await expect(question(page, first).getByText("Right answer")).toBeVisible();
  await expect(question(page, first).getByText("Hidden words")).toBeVisible();
  await expect(page.getByRole("button", { name: "Answer again" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open the lesson: How does a queue work?" })).toHaveAttribute("href", "/lessons/how-queues-work");
  await next(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Question 2 of 3")).toBeFocused();

  await pick(page, second, ["In a line", "In a ring"]);
  await expect(question(page, second).getByText("That’s right")).toBeVisible();
  await next(page).click();
  await question(page, third).getByRole("textbox").fill("My own words");
  await question(page, third).getByRole("button", { name: "Compare" }).click();
  await expect(question(page, third).getByText("Secret model")).toBeVisible();
  await question(page, third).getByRole("button", { name: "Partly" }).click();
  await page.getByRole("button", { name: "See how it went" }).click();

  const result = page.getByRole("heading", { name: "1 of 3 got it" });
  await expect(result).toBeFocused();
  const again = page.getByRole("region", { name: "To look at again" });
  await expect(again.getByRole("listitem")).toHaveText([new RegExp(first.replace("?", "\\?")), new RegExp(third.replace("?", "\\?"))]);
  // The same after a reload, with every solution.
  await page.reload();
  await expect(result).toBeVisible();
  for (const prompt of [first, second, third]) await expect(question(page, prompt).getByText("Hidden words")).toBeVisible();
  await expect(question(page, third).getByText("My own words")).toBeVisible();
  expect(await savedAnswers()).toEqual([
    { question_id: `${day}-1`, result: "not-yet" }, { question_id: `${day}-2`, result: "got-it" }, { question_id: `${day}-3`, result: "partly" },
  ]);
  expect(await databaseQuery("select 1 from lesson_progress")).toEqual([]);

  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByText("2 questions")).toBeVisible();
  await expect(page.getByRole("region", { name: "Quiz" })).toHaveCount(0);
  // It is one of the earlier ones now.
  await page.goto("/quiz");
  await expect(heading(page)).toHaveText("No quiz for now");
  await page.getByRole("link", { name: "Earlier quizzes" }).click();
  await expect(page.getByRole("listitem")).toContainText("1 of 3 got it");
  await page.getByRole("link", { name: /Standing in line/ }).click();
  await expect(result).toBeVisible();
});

test("no answer and no explanation reaches the browser before its question is answered", async ({ page }) => {
  await addQuiz();
  const sent = listen(page);
  await page.goto("/");
  await page.goto("/quiz");
  await expect.poll(isOpened).toHaveLength(1);
  await question(page, first).getByLabel("In a line").check();
  await page.waitForLoadState("networkidle");
  expect(sent.length).toBeGreaterThan(1);
  for (const secret of secrets) expect(sent.join("\n")).not.toContain(secret);
  await question(page, first).getByRole("button", { name: "Check" }).click();
  await expect(question(page, first).getByText("That’s right")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect.poll(() => sent.join("\n")).toContain("Hidden words");
  expect(sent.join("\n")).not.toContain("Secret model");
});

test("leaving halfway: it goes on where it was, with the typed words, and Today says so", async ({ page }) => {
  await addQuiz();
  await page.goto("/quiz");
  await pick(page, first, ["In a line"]);
  // Left before "Next question".
  await expect(next(page)).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Quiz" })).toContainText("2 of 3 questions left");
  await page.getByRole("link", { name: "Go on" }).click();
  await expect(page.getByText("Question 2 of 3")).toBeVisible();
  await pick(page, second, ["In a line"]);
  await next(page).click();
  await question(page, third).getByRole("textbox").fill("Words I typed");
  await page.goto("/");
  await expect(page.getByText("Words you have not saved yet")).toHaveCount(0);
  await page.goto("/quiz");
  await expect(question(page, third).getByRole("textbox")).toHaveValue("Words I typed");
  // Also between the model answer and the judgement.
  await question(page, third).getByRole("button", { name: "Compare" }).click();
  await expect(question(page, third).getByText("Secret model")).toBeVisible();
  await page.reload();
  await expect(question(page, third).getByRole("textbox")).toHaveValue("Words I typed");

  await page.getByRole("button", { name: "Log out" }).click();
  const ask = page.getByRole("dialog", { name: "Log out?" });
  await expect(ask).toContainText("1 text you typed in is not saved");
  await ask.getByRole("link", { name: "See your quiz" }).click();
  await expect(ask).toHaveCount(0);
  await question(page, third).getByRole("button", { name: "Compare" }).click();
  await question(page, third).getByRole("button", { name: "Got it" }).click();
  await page.getByRole("button", { name: "See how it went" }).click();
  await expect(page.getByRole("heading", { name: "2 of 3 got it" })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("parked-draft:")))).toEqual([]);
});

test("two tabs ask no question twice, and lose no answer or words", async ({ page, context }) => {
  await addQuiz();
  await page.goto("/quiz");
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/quiz");
  await question(other, first).getByLabel("In a heap").check();
  await pick(page, first, ["In a line"]);
  await expect(next(page)).toBeVisible();
  // The first answer counts, and the other tab says so.
  await question(other, first).getByRole("button", { name: "Check" }).click();
  await expect(other.getByText("You answered this on another screen before. That answer counts.")).toBeVisible();
  await expect(question(other, first).getByText("That’s right")).toBeVisible();
  await next(other).click();
  await pick(other, second, ["In a line", "In a ring"]);
  await expect(next(other)).toBeVisible();

  // Coming back to the first tab, it knows what was answered meanwhile.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForLoadState("networkidle");
  await next(page).click();
  await expect(page.getByText("Question 3 of 3")).toBeVisible();
  await question(page, third).getByRole("textbox").fill("Words of one");
  await next(other).click();
  const field = question(other, third).getByRole("textbox");
  await field.fill("Words of two");
  for (const tab of [page, other]) await question(tab, third).getByRole("button", { name: "Compare" }).click();
  await question(page, third).getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("button", { name: "See how it went" })).toBeVisible();
  await question(other, third).getByRole("button", { name: "Not yet" }).click();
  await expect(other.getByText("That answer counts.")).toBeVisible();
  await expect(question(other, third).getByText("Words of one")).toBeVisible();
  await expect(other.getByText("Words of two")).toBeVisible();
  await other.getByRole("button", { name: "Throw these words away" }).click();
  await expect(other.getByText("Words of two")).toHaveCount(0);
  expect((await savedAnswers()).map((row) => (row as { result: string }).result)).toEqual(["got-it", "got-it", "got-it"]);
});

test("an answer that could not be saved stays, with Try again", async ({ page }) => {
  await addQuiz();
  await page.goto("/quiz");
  await expect.poll(isOpened).toHaveLength(1);
  await page.waitForLoadState("networkidle");
  const cut = async () => page.route("**/quiz/**", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await cut();
  await pick(page, first, ["In a line"]);
  await expect(question(page, first).getByText("Your answer could not be saved.")).toBeVisible();
  await expect(question(page, first).getByLabel("In a line")).toBeChecked();
  await page.unroute("**/quiz/**");
  await question(page, first).getByRole("button", { name: "Try again" }).click();
  await expect(question(page, first).getByText("That’s right")).toBeVisible();
  await next(page).click();
  await pick(page, second, ["In a line"]);
  await next(page).click();
  await question(page, third).getByRole("textbox").fill("Mine");
  await question(page, third).getByRole("button", { name: "Compare" }).click();
  await expect(question(page, third).getByText("How close was yours?")).toBeVisible();
  await cut();
  await question(page, third).getByRole("button", { name: "Partly" }).click();
  await expect(question(page, third).getByText("Your answer could not be saved.")).toBeVisible();
  await expect(question(page, third).getByText("Mine")).toBeVisible();
  await page.unroute("**/quiz/**");
  await question(page, third).getByRole("button", { name: "Try again" }).click();
  await expect(question(page, third).getByText("You said: partly")).toBeVisible();
});

test("a file that changes: before the quiz is opened it counts, after that it does not", async ({ page }) => {
  const { id } = await addQuiz();
  await databaseQuery("update quiz set title = 'Corrected', revision = 2");
  await page.goto("/quiz");
  await expect(heading(page)).toHaveText("Corrected");
  await expect.poll(isOpened).toHaveLength(1);
  await page.waitForLoadState("networkidle");
  // As when it changed between the page and the answer.
  await databaseQuery("update quiz set revision = 3");
  await pick(page, first, ["In a line"]);
  await expect(page.getByText("This quiz has changed.")).toBeVisible();
  await page.getByRole("button", { name: "Open it again" }).click();
  await pick(page, first, ["In a line"]);
  await expect(question(page, first).getByText("That’s right")).toBeVisible();
  await expect(page).toHaveURL(`/quiz/${id}`);
});

test("a question that was not got waits on Review and on its lesson's cheat sheet", async ({ page }) => {
  await addQuiz();
  await page.goto("/quiz");
  await pick(page, first, ["In a heap"]);
  await expect(next(page)).toBeVisible();
  await page.goto("/notes/how-queues-work");
  await expect(page.getByRole("region", { name: "Answers to review" })).toContainText(first);
  await expect(page.getByRole("region", { name: "Answers to review" })).toContainText("From a quiz");
  await page.goto("/");
  await expect(page.getByText("1 question", { exact: true })).toBeVisible();
  const html = await (await page.goto("/review"))?.text();
  for (const secret of [...secrets, second]) expect(html).not.toContain(secret);
  await expect(page.getByRole("heading", { name: "How does a queue work?" })).toBeVisible();
  await pick(page, first, ["In a line"]);
  await expect(page.getByText("This one is off your list.")).toBeVisible();
  await page.goto("/review");
  await expect(heading(page)).toHaveText("Nothing to review");
  // The quiz itself stays as it was.
  await page.goto("/quiz/earlier");
  await expect(page.getByRole("listitem")).toContainText("half done");
  expect(await databaseQuery("select result from question_answer where quiz_id is not null")).toEqual([{ result: "not-yet" }]);
});

test("a day without a quiz is just a day, and old ones do not pile up", async ({ page }) => {
  const { id } = await addQuiz({ daysAgo: 5 });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Quiz" })).toHaveCount(0);
  await page.goto("/quiz");
  await expect(heading(page)).toHaveText("No quiz for now");
  await expect(page.getByText("Quizzes arrive through the exchange, and none is connected.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Earlier quizzes" })).toHaveCount(0);
  for (const address of [id, "x", "00000000-0000-4000-8000-000000000000"]) {
    await page.goto(`/quiz/${address}`);
    await expect(heading(page)).toHaveText("No quiz for now");
  }
  await page.goto("/quiz/earlier");
  await expect(page.getByText("The quizzes you took are here.")).toBeVisible();
});

test("a quiz about a lesson that is gone can still be taken", async ({ page }) => {
  await addQuiz({ lessonId: "not-there" });
  await page.goto("/quiz");
  await pick(page, first, ["In a heap"]);
  await expect(question(page, first).getByText("Not quite")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open the lesson/ })).toHaveCount(0);
  await page.goto("/review");
  await expect(heading(page)).toHaveText("Nothing to review");
});

for (const [name, width, height] of [["phone", 375, 812], ["desktop", 1280, 800]] as const) {
  test(`every screen of the quiz fits and passes axe on a ${name}, in both themes`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    const check = async (screen: string) => {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        // The links in the header fade to their new colour.
        await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(resolve); }));
        await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), screen).toBeLessThanOrEqual(width);
        expect((await new AxeBuilder({ page }).analyze()).violations, `${screen} in ${colorScheme}`).toEqual([]);
        const small = await page.locator("main").locator("a, button, label:has(input)").evaluateAll((all) =>
          all.filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width < 44 || height < 44).length);
        expect(small, `${screen} has small targets`).toBe(0);
        if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/${name}-${colorScheme}-${screen}.png`, fullPage: true });
      }
    };
    await page.goto("/quiz");
    await expect(heading(page)).toHaveText("No quiz for now");
    await check("none");
    await addQuiz();
    await page.goto("/");
    await check("today");
    await page.goto("/quiz");
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await check("question");
    await pick(page, first, ["In a heap"]);
    await expect(next(page)).toBeVisible();
    await check("feedback");
    await next(page).click();
    await pick(page, second, ["In a line", "In a ring"]);
    await next(page).click();
    await question(page, third).getByRole("textbox").fill("Because they agreed on it");
    await question(page, third).getByRole("button", { name: "Compare" }).click();
    await expect(question(page, third).getByText("How close was yours?")).toBeVisible();
    await check("compare");
    await question(page, third).getByRole("button", { name: "Got it" }).click();
    await page.getByRole("button", { name: "See how it went" }).click();
    await expect(page.getByRole("heading", { name: "2 of 3 got it" })).toBeVisible();
    await check("end");
    await addQuiz({ daysAgo: 1, title: "The day before" });
    await databaseQuery("update quiz set opened_at = now()");
    await page.goto("/quiz/earlier");
    await check("earlier");
    await page.goto("/review");
    await check("review");
  });
}

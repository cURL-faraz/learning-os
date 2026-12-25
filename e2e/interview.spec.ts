import type { Page } from "@playwright/test";
import { addQuiz, databaseQuery, expect, learnerTest as test, screenChecker } from "./support/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const words = (page: Page) => page.getByRole("textbox");
/** The fixture lesson has a question with one answer, one with several and a short one. */
const done = "insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() - interval '20 days' from learner";
const shortOne = "Why does a queue feel fair?";
const secret = "Nobody can be overtaken";
const saved = () => databaseQuery("select question_id, result from question_answer order by answered_at");
const given = async () => ((await databaseQuery("select given from interview order by began_at desc"))[0] as { given: Record<string, unknown> }).given;
/** As if it had begun so much earlier. */
const letPass = (interval: string) => databaseQuery(`update interview set began_at = began_at - interval '${interval}'`);
const comeBack = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event("focus")); });

async function begin(page: Page, minutes: 10 | 20 = 10) {
  await databaseQuery(done);
  await page.goto("/interview");
  await page.getByRole("button", { name: `${minutes} minutes` }).click();
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
}

test("an interview with the keyboard: no results in between, then each answer is compared", async ({ page }) => {
  const sent: string[] = [];
  await databaseQuery(done);
  await page.goto("/quiz");
  await page.getByRole("link", { name: "Mock interview" }).press("Enter");
  await expect(heading(page)).toHaveText("Mock interview");
  page.on("response", (response) => {
    if (["script", "stylesheet"].includes(response.request().resourceType())) return;
    void response.text().then((text) => sent.push(text), () => undefined);
  });
  await page.getByRole("button", { name: "10 minutes 3 questions" }).press("Enter");
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await expect(page.getByText("10 minutes left", { exact: true })).toBeVisible();
  // The short one is first.
  await expect(page.getByRole("heading", { name: shortOne })).toBeVisible();
  await words(page).fill("Everyone waits for their turn");
  await button(page, "Next question").press("Enter");
  await expect(page.getByText("Question 2 of 3")).toBeFocused();
  await expect(page.getByText(/got it|right|model answer/i)).toHaveCount(0);
  await button(page, "Leave this one out").press("Enter");
  await expect(page.getByText("Question 3 of 3")).toBeFocused();
  await page.locator("main").getByRole("radio").or(page.locator("main").getByRole("checkbox")).first().press("Space");
  await page.waitForLoadState("networkidle");
  for (const text of sent) expect(text).not.toContain(secret);
  await button(page, "Finish").press("Enter");
  await expect(page.getByText("Answer 1 of 2")).toBeFocused();
  expect(await saved()).toEqual([]);

  await expect(page.getByText("Everyone waits for their turn")).toBeVisible();
  await expect(words(page)).toHaveCount(0);
  await button(page, "Compare").press("Enter");
  await expect(page.getByText(secret)).toBeVisible();
  await button(page, "Partly").press("Enter");
  await expect(page.getByText("You said: partly")).toBeVisible();
  await button(page, "Next answer").press("Enter");
  await expect(page.getByText("Answer 2 of 2")).toBeFocused();
  await button(page, "Compare").press("Enter");
  await button(page, "See how it went").press("Enter");
  await expect(page.getByRole("heading", { name: /^[01] of 2 got it$/ })).toBeFocused();
  await expect(page.locator("main")).not.toContainText("%");
  await expect(page.getByRole("region", { name: "Not answered" }).getByRole("listitem")).toHaveCount(1);
  expect(await saved()).toHaveLength(2);
  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByRole("region", { name: "Mock interview" })).toHaveCount(0);
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: shortOne })).toBeVisible();
});

test("the clock goes on from when it began: after a reload, in another tab and while the page slept", async ({ page, context }) => {
  await begin(page);
  await words(page).fill("Half an ans");
  await letPass("4 minutes 30 seconds");
  await page.reload();
  await expect(page.getByText("6 minutes left", { exact: true })).toBeVisible();
  await expect(words(page)).toHaveValue("Half an ans");
  const other = await context.newPage();
  await other.goto("/interview");
  await expect(other.getByText("6 minutes left", { exact: true })).toBeVisible();
  await other.close();
  await button(page, "Hide the time").click();
  await expect(page.getByText(/minutes? left/).and(page.locator(":not([role=status])"))).toHaveCount(0);
  await page.reload();
  await expect(button(page, "Show the time")).toBeVisible();
  await page.waitForLoadState("networkidle");
  // The computer sleeps: no timer runs, and then it is an hour later.
  await page.clock.setFixedTime(new Date(Date.now() + 3_600_000));
  await expect(page.getByText("Time is up. Take the time you need to finish this answer.")).toBeVisible();
  await expect(words(page)).toHaveValue("Half an ans");
});

test("a screen reader hears the time at the start, at half, at the last minute and at the end, and no more", async ({ page }) => {
  await page.clock.install();
  await begin(page);
  await page.evaluate(() => {
    const heard: string[] = [];
    (window as unknown as { heard: string[] }).heard = heard;
    const region = document.querySelector("main p[role=status].sr-only");
    heard.push(region?.textContent ?? "");
    if (region) new MutationObserver(() => { heard.push(region.textContent); }).observe(region, { childList: true, characterData: true, subtree: true });
  });
  for (let minute = 0; minute < 11; minute++) await page.clock.runFor(60_000);
  const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard.filter(Boolean));
  expect(heard).toEqual(["10 minutes left.", "5 minutes left.", "About a minute left.", "Time is up. You can finish this answer."]);
});

test("time runs out while typing and offline: no word is lost, and the answer is the last one", async ({ page, context }) => {
  await begin(page);
  await words(page).fill("Everyone wai");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  await page.clock.setFixedTime(new Date(Date.now() + 15 * 60_000));
  await expect(page.getByText(/^Time is up\. Take/)).toBeVisible();
  await comeBack(page);
  await words(page).press("End");
  await words(page).pressSequentially("ts their turn");
  await button(page, "Finish").click();
  await expect(page.getByText("That could not be saved. Your answer is still here.")).toBeVisible();
  await expect(words(page)).toHaveValue("Everyone waits their turn");
  await letPass("15 minutes");
  await context.setOffline(false);
  await button(page, "Try again").click();
  await expect(page.getByText("Answer 1 of 1")).toBeVisible();
  await expect(page.getByText("Everyone waits their turn")).toBeVisible();
  expect(await given()).toEqual({ "queue-fair": ["Everyone waits their turn"] });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("parked-draft:")))).toEqual([]);
});

test("a lost reply and a second try store an answer once, and two tabs lose no words", async ({ page, context }) => {
  await begin(page);
  const other = await context.newPage();
  await other.goto("/interview");
  await expect(other.getByText("Question 1 of 3")).toBeVisible();
  await words(page).fill("From the first");
  let isLost = false;
  await page.route("**/interview/**", async (route) => {
    if (route.request().method() !== "POST" || isLost) return route.fallback();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
  await button(page, "Next question").click();
  await expect(page.getByText("That could not be saved.")).toBeVisible();
  await button(page, "Try again").click();
  await expect(page.getByText("Question 2 of 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Words you did not save" })).toHaveCount(0);
  // The other tab does not know yet.
  await words(other).fill("From the second");
  await button(other, "Next question").click();
  await expect(other.getByText("Question 2 of 3")).toBeVisible();
  await expect(other.getByRole("region", { name: "Words you did not save" })).toContainText("From the second");
  expect(await given()).toEqual({ "queue-fair": ["From the first"] });
  await button(other, "End early").click();
  await expect(button(other, "End it now")).toBeFocused();
  await button(other, "End it now").click();
  await expect(other.getByText("Answer 1 of 1")).toBeVisible();
  await comeBack(page);
  await expect(page.getByText("Answer 1 of 1")).toBeVisible();
  for (const [tab, rating] of [[page, "Got it"], [other, "Not yet"]] as const) {
    await button(tab, "Compare").click();
    await button(tab, rating).click();
  }
  await expect(other.getByText("You compared this before. What you said then counts.")).toBeVisible();
  expect(await saved()).toEqual([{ question_id: "queue-fair", result: "got-it" }]);
});

for (const isFirstLeftOut of [false, true]) {
  test(`words typed in an interview that was left for a day are found from Today${isFirstLeftOut ? ", also when all before them was left out" : ""}`, async ({ page }) => {
    await begin(page);
    if (isFirstLeftOut) {
      await button(page, "Leave this one out").click();
      await expect(page.getByText("Question 2 of 3")).toBeVisible();
      // The others are not short here.
      await databaseQuery("update interview set given = '{}', questions = jsonb_build_array(jsonb_set(questions->0, '{question,id}', '\"other\"'), questions->0, questions->1)");
      await databaseQuery(`update interview set given = '{"other": null}'`);
      await page.reload();
    }
    await words(page).fill("Typed, and never sent");
    await letPass("2 days");
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Quiz and mock interview" })).toBeVisible();
    await page.getByRole("link", { name: "Go to the quiz" }).click();
    await page.getByRole("link", { name: "Mock interview" }).click();
    const left = page.getByRole("region", { name: "Words you did not save" });
    await expect(left).toContainText("Typed, and never sent");
    await left.getByRole("link", { name: "Finish this answer" }).click();
    await expect(words(page)).toHaveValue("Typed, and never sent");
    await button(page, "Finish").click();
    await expect(page.getByText("Answer 1 of 1")).toBeVisible();
    await button(page, "Compare").click();
    await button(page, "Got it").click();
    await page.goto("/interview");
    await expect(heading(page)).toHaveText("Mock interview");
    await expect(left).toHaveCount(0);
  });
}

test("a lost reply says nothing about the next question, and the focus moves there", async ({ page }) => {
  await begin(page);
  await words(page).fill("Saved, but nobody heard");
  let isLost = false;
  await page.route("**/interview/**", async (route) => {
    if (route.request().method() !== "POST" || isLost) return route.fallback();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
  await button(page, "Next question").click();
  await expect(page.getByText("That could not be saved.")).toBeVisible();
  await comeBack(page);
  await expect(page.getByText("Question 2 of 3")).toBeFocused();
  await expect(page.getByText("That could not be saved.")).toHaveCount(0);
  await expect(button(page, "Next question")).toBeVisible();
  await expect(page.getByRole("region", { name: "Words you did not save" })).toHaveCount(0);
  expect(await given()).toEqual({ "queue-fair": ["Saved, but nobody heard"] });
});

/** The next save gets through, and its reply gets lost. */
async function loseReply(page: Page) {
  let isLost = false;
  await page.route("**/interview/**", async (route) => {
    if (route.request().method() !== "POST" || isLost) return route.fallback();
    isLost = true;
    await route.fetch();
    return route.abort();
  });
}

for (const [next, check] of [
  ["the page of the interviews does not call its words unsaved", async (page: Page) => {
    await page.goto("/interview");
    await expect(heading(page)).toHaveText("Mock interview");
    // They were in this browser until the page knew better.
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("parked-draft:")).length)).toBe(0);
    await expect(page.getByRole("region", { name: "Words you did not save" })).toHaveCount(0);
  }],
  ["log out does not ask about them", async (page: Page) => {
    await page.goto("/");
    await button(page, "Log out").click();
    await expect(page).toHaveURL(/\/login/);
  }],
] as const) {
  test(`an interview that was ended early, and whose last reply got lost: ${next}`, async ({ page }) => {
    await begin(page);
    await words(page).fill("  Saved, but nobody heard ");
    await loseReply(page);
    await button(page, "End early").click();
    await button(page, "End it now").click();
    await expect(page.getByText("That could not be saved.")).toBeVisible();
    expect(await given()).toEqual({ "queue-fair": [expect.stringContaining("Saved, but nobody heard")] });
    await check(page);
  });
}

test("left for a day, it ends by itself, and typed words can still be compared", async ({ page }) => {
  await begin(page);
  await words(page).fill("First answer");
  await button(page, "Next question").click();
  await expect(page.getByText("Question 2 of 3")).toBeVisible();
  await page.goto("/");
  const row = page.getByRole("region", { name: "Mock interview" });
  await expect(row).toContainText("Your mock interview is running");
  await letPass("11 minutes");
  await page.reload();
  await expect(row).toContainText("Time is up in your mock interview");
  await letPass("2 days");
  await page.reload();
  await expect(row).toContainText("Your mock interview has an answer to compare");
  await row.getByRole("link", { name: "Compare" }).click();
  await expect(page.getByText("Answer 1 of 1")).toBeVisible();

  // The words of the first question of another one are only in the browser.
  await databaseQuery("delete from interview");
  await page.goto("/interview");
  await page.getByRole("button", { name: "20 minutes" }).click();
  await words(page).fill("Typed, and then left");
  await letPass("2 days");
  await page.reload();
  await expect(page.getByText("This interview has ended. You can still finish this answer.")).toBeVisible();
  // Emptied to write anew, the field stays.
  await words(page).fill("");
  await words(page).fill("Typed, and then left");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "See your mock interview" }).click();
  await button(page, "Finish").click();
  await expect(page.getByText("Answer 1 of 1")).toBeVisible();
  await button(page, "Compare").click();
  await expect(page.getByText("Typed, and then left")).toBeVisible();
});

test("without three questions it says what is missing, and an interview is in the way of no quiz", async ({ page }) => {
  await page.goto("/interview");
  await expect(page.getByText("It needs 3 questions, and none is ready. They come from lessons that are done and from earlier quizzes.")).toBeVisible();
  await begin(page);
  await page.goto("/quiz");
  await expect(heading(page)).toHaveText("No quiz for now");
  await expect(page.getByText("It needs 3 questions, and none is ready.")).toBeVisible();
  await expect(page.getByText("Those you answered or compared today, or that wait in a quiz or an interview, are left out.")).toBeVisible();
  await addQuiz();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Mock interview" })).toBeVisible();
  await page.getByRole("link", { name: "Take the quiz" }).click();
  await expect(heading(page)).toHaveText("Standing in line");
});

test("when no quiz has arrived, the app makes one from the bank and says so, once a day", async ({ page, context }) => {
  await databaseQuery(done);
  await page.goto("/quiz");
  await expect(page.getByText("Or the app puts one together now: 3 questions from your done lessons and earlier quizzes.")).toBeVisible();
  await context.setOffline(true);
  await button(page, "Make a quiz").click();
  await expect(page.getByText("That did not get through. Try it again.")).toBeVisible();
  await context.setOffline(false);
  const other = await context.newPage();
  await other.goto("/quiz");
  await Promise.all([button(page, "Make a quiz").click(), button(other, "Make a quiz").click()]);
  for (const tab of [page, other]) await expect(tab.getByText("The app put this quiz together from your done lessons and earlier quizzes.")).toBeVisible();
  expect(page.url()).toBe(other.url());
  const prompt = await page.getByRole("heading", { level: 3 }).textContent();
  await page.reload();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(prompt ?? "");
  for (let index = 0; index < 3; index++) {
    const card = page.locator("main section").first();
    if (await words(page).count()) {
      await words(page).fill("Mine");
      await button(page, "Compare").click();
      await button(page, "Got it").click();
    } else {
      await card.locator("input").first().check();
      await button(page, "Check").click();
    }
    await page.getByRole("button", { name: /Next question|See how it went/ }).click();
  }
  await expect(page.getByRole("heading", { name: /of 3 got it/ })).toBeVisible();
  await page.goto("/quiz");
  await expect(page.getByText("You finished a quiz today, and one a day is enough.")).toBeVisible();
  // One that arrives later that day is next.
  await addQuiz();
  await page.goto("/quiz");
  await expect(heading(page)).toHaveText("Standing in line");
});

for (const [name, width, height] of [["phone", 375, 812], ["desktop", 1280, 800]] as const) {
  test(`every screen of the interview fits and passes axe on a ${name}, in both themes`, async ({ page }) => {
    test.slow();
    const check = await screenChecker(page, name, width, height);
    await page.goto("/interview");
    await check("too-few");
    await databaseQuery(done);
    await addQuiz();
    await page.goto("/");
    await expect(heading(page)).toHaveText("A quiz is waiting");
    await check("quiz-card");
    await databaseQuery("delete from quiz");
    await page.goto("/quiz");
    await expect(button(page, "Make a quiz")).toBeVisible();
    await check("bank-offer");
    await button(page, "Make a quiz").click();
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await check("bank-quiz");
    await databaseQuery("delete from quiz");
    await page.goto("/interview");
    await expect(page.getByRole("heading", { name: "How long?" })).toBeVisible();
    await check("choose");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await expect(page.getByText("Question 1 of 3")).toBeVisible();
    await words(page).fill("Because the order of joining is the order of leaving");
    await button(page, "End early").click();
    await check("asking");
    await button(page, "Go on with it").click();
    await expect(button(page, "End early")).toBeFocused();
    await button(page, "Next question").click();
    await expect(page.getByText("Question 2 of 3")).toBeVisible();
    await check("options");
    await letPass("11 minutes");
    await page.goto("/");
    await check("today");
    await page.getByRole("link", { name: "Finish it" }).click();
    await expect(page.getByText(/^Time is up\. Take/)).toBeVisible();
    await check("time-up");
    await page.locator("main input").first().check();
    await button(page, "Finish").click();
    await expect(page.getByText("Answer 1 of 2")).toBeVisible();
    await check("compare");
    await button(page, "Compare").click();
    await expect(page.getByText(secret)).toBeVisible();
    await check("model-answer");
    await page.goto("/interview");
    await check("choose-again");
    await page.getByRole("link", { name: "Compare" }).click();
    await button(page, "Compare").click();
    await button(page, "Got it").click();
    await button(page, "Next answer").click();
    await check("compare-options");
    await button(page, "Compare").click();
    await button(page, "See how it went").click();
    await expect(page.getByRole("heading", { name: /of 2 got it/ })).toBeVisible();
    await check("end");
    await databaseQuery("update interview set given = '{}', finished_at = now()");
    await databaseQuery("delete from question_answer");
    await page.reload();
    await expect(heading(page)).toHaveText("No answers this time");
    await check("no-answers");
  });
}

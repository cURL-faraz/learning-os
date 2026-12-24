import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { answerFixtureQuestions, databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/how-queues-work";
/** The bar's button, which says what it does. A board has its own two. */
const next = (page: Page) => page.locator("[data-bar]").getByRole("button", { name: /^(Next (scene|step)|See the board)$/ });
const previous = (page: Page) => page.getByRole("button", { name: "Previous", exact: true });
const stepTitle = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
/** What the eye should go to: at most one at a time. */
const mainButtons = (page: Page) => page.locator("main").locator("button, a").and(page.locator(".bg-focus"));
const panel = (page: Page) => page.getByRole("region", { name: "Exercise: Take the next item" });
const scene = (page: Page) => page.getByRole("region", { name: "Tokenizer" });
const editor = (page: Page) => page.getByRole("textbox", { name: "Your code" });
const stage = (page: Page, count: string) => page.getByText(`Scene ${count}`, { exact: true });
const rightCode = "def take_next(items):\n    return items[0] if items else None\n";

/** Lets the app's saves fail, as without a connection. Only those whose data matches, if given. */
async function failSaves(page: Page, matching = /./s) {
  await page.route("**/lessons/**", (route) => {
    const request = route.request();
    return request.method() === "POST" && matching.test(request.postData() ?? "") ? route.abort() : route.fallback();
  });
}
const letSavesPass = (page: Page) => page.unroute("**/lessons/**");

/** A made-up lesson as a vault file. */
const sample = (id: string, steps: string, title = "A sample") => ({
  [`Lessons/${id}/lesson.md`]: `---\nid: ${id}\ntitle: ${title}\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n${steps}`,
});
const boardBlock = "```los:board\nid: queue-flow\n```\n";
const exerciseBlock = (id: string, title: string) =>
  `\`\`\`los:exercise\nid: ${id}\ntitle: ${title}\nprompt: Do it.\nstarter: "x = 0"\ntests: [{ name: works, code: assert x }]\nsolution: "x = 1"\n\`\`\`\n`;
const questionBlock = (options: string, prompt = "Pick one.", explanation = "Because.") =>
  `\`\`\`los:question\nid: sample-pick\nkind: single\nprompt: ${prompt}\noptions: [${options}, other]\nanswer: other\nexplanation: ${explanation}\nnodes: []\n\`\`\`\n`;
const longText = "Words that fill the screen.\n\n".repeat(24);

test("the lesson goes from its first step to done, and a wrong answer does not block", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  test.slow();
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(lesson);
  // No answer is in the page before the learner gave one.
  expect(await response?.text()).not.toContain("first in, first out");
  await expect(page.getByText("About 10 minutes in all.")).toBeVisible();

  // The board's two stages come first, and then the next step.
  await expect(stage(page, "1 of 2")).toBeVisible();
  await next(page).click();
  await expect(stage(page, "2 of 2")).toBeVisible();
  await previous(page).click();
  await expect(stage(page, "1 of 2")).toBeVisible();
  await expect(next(page)).toHaveText("Next scene");
  await next(page).click();
  await expect(next(page)).toHaveText("Next step");
  await expect(stepTitle(page, "Wait your turn")).toBeVisible();
  await next(page).click();
  await expect(stepTitle(page, "Spaces count")).toBeFocused();
  await expect(page.getByText("in all.")).toHaveCount(0);
  await expect(page.getByText("o200k_base")).toBeVisible();
  await next(page).click();
  await next(page).click();

  // Python loads and runs in the lesson, under the lesson's own page policy.
  await expect(stepTitle(page, "Write it yourself")).toBeFocused();
  await expect(mainButtons(page)).toHaveText(["Run tests"]);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("Fix this one first", { timeout: 30_000 });
  await expect(mainButtons(page)).toHaveText(["Run tests"]);
  await page.getByRole("button", { name: "Show a hint" }).click();
  await expect(page.getByText("An empty list counts as false")).toBeVisible();
  await editor(page).fill(rightCode);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("All 2 tests pass");
  await expect(mainButtons(page)).toHaveText(["Next step"]);
  await expect.poll(() => databaseQuery("select passed from exercise_attempt order by attempted_at")).toEqual([{ passed: false }, { passed: true }]);
  await next(page).click();

  await expect(stepTitle(page, "Check yourself")).toBeFocused();
  await expect(next(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "3 questions left" })).toBeVisible();

  const single = page.getByRole("region", { name: "Three people join a queue." });
  await single.getByLabel("The one who came last").check();
  await single.getByRole("button", { name: "Check" }).click();
  await expect(single.getByText("Not quite")).toBeVisible();
  await expect(single.getByText("A queue is first in, first out.")).toBeVisible();

  const short = page.getByRole("region", { name: "Why does a queue feel fair?" });
  await short.getByRole("textbox").fill("You wait as long as it takes.");
  await short.getByRole("button", { name: "Compare" }).click();
  await expect(short.getByText("Nobody can be overtaken")).toBeVisible();
  await short.getByRole("button", { name: "Partly" }).click();
  await expect(short.getByText("You said: partly")).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 question left" })).toBeVisible();
  const multiple = page.getByRole("region", { name: "Which of these" });
  await page.getByRole("button", { name: /^Which of these.*on this step$/ }).press("Enter");
  await expect(multiple).toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(multiple.getByLabel("wait")).toBeFocused();
  await multiple.getByLabel("wait").check();
  await multiple.getByLabel("go").check();
  await multiple.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.getByText("You can say why a queue is fair")).toBeVisible();
  await expect(page.locator("dl dd")).toHaveText(["1 passed", "1 Got it, 1 Partly, 1 Not yet", "2 questions"]);
  await expect(mainButtons(page)).toHaveText(["Go to Today"]);
  expect(await databaseQuery("select question_id, result, node_ids from question_answer order by answered_at")).toEqual([
    { question_id: "queue-order", result: "not-yet", node_ids: ["queues"] },
    { question_id: "queue-fair", result: "partly", node_ids: ["queues", "stacks"] },
    { question_id: "queue-examples", result: "got-it", node_ids: ["queues"] },
  ]);

  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You are up to date");
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(page.getByRole("listitem").getByRole("button", { name: "How does a queue work? Queues · Done" })).toBeVisible();
  expect(errors).toEqual([]);

  // The answers are still there.
  await page.goto(lesson);
  await goToStep(page, 5);
  await expect(single.getByText("Not quite")).toBeVisible();
  await single.getByRole("button", { name: "Answer again" }).click();
  await expect(single.getByLabel("The one who came first")).toBeFocused();
});

test("several options are right only together, with their spaces", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 5);
  const multiple = page.getByRole("region", { name: "Which of these" });
  await multiple.getByLabel("wait").check();
  // What is picked is kept while the learner looks at another step.
  await goToStep(page, 3);
  await goToStep(page, 5);
  await multiple.getByLabel("go").check();
  await multiple.getByRole("button", { name: "Check" }).click();
  await expect(multiple.getByText("That’s right")).toBeVisible();
});

test("the end lists what is left and leads to it, and only a skip or a pass finishes an exercise", async ({ page }) => {
  await answerFixtureQuestions();
  await page.goto(lesson);
  await goToStep(page, 5);
  await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toHaveCount(0);
  await page.getByRole("button", { name: "Take the next item Exercise, step 4" }).click();
  await expect(stepTitle(page, "Write it yourself")).toBeFocused();
  await expect(panel(page)).toContainText('take_next(["a", "b"])');

  // An opened solution leaves the exercise to do.
  await page.getByRole("tab", { name: "Solution" }).click();
  await expect(mainButtons(page)).toHaveText(["Run tests"]);
  await next(page).click();
  await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();

  await previous(page).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("button", { name: "Skipped for now" })).toBeFocused();
  await expect(page.getByText("This exercise waits in Review until it passes.")).toBeVisible();
  await expect(mainButtons(page)).toHaveText(["Next step"]);
  await next(page).click();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.locator("dl dd")).toHaveText(["1 skipped", "1 Got it, 1 Partly, 1 Not yet", "1 exercise and 2 questions"]);

  // After a reload the panel reports the solution once more, which changes nothing.
  await page.reload();
  await goToStep(page, 4);
  await expect(page.getByRole("button", { name: "Skipped for now" })).toBeVisible();
  await page.getByRole("tab", { name: "Solution" }).click();
  await goToStep(page, 5);
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.getByText("could not be saved")).toHaveCount(0);
});

test("a skip that cannot be saved stays known until Try again saves it", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 4);
  await page.waitForLoadState("networkidle");
  await failSaves(page);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByText("Your progress on the exercise could not be saved.")).toBeVisible();
  await expect(mainButtons(page)).toHaveText(["Next step"]);
  await letSavesPass(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("could not be saved")).toHaveCount(0);
  expect(await databaseQuery("select exercise_id from skipped_exercise")).toEqual([{ exercise_id: "take-next" }]);
});

test("the learner may go on from an exercise without doing it", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 4);
  await next(page).click();
  await expect(stepTitle(page, "Check yourself")).toBeFocused();
});

test("the whole lesson works with the keyboard alone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(lesson);
  await page.waitForLoadState("networkidle");
  const press = (key: string) => page.keyboard.press(key);
  await press("ArrowRight");
  await expect(stage(page, "2 of 2")).toBeVisible();
  await press("ArrowRight");
  await expect(stepTitle(page, "Spaces count")).toBeFocused();
  await press("ArrowLeft");
  await expect(stepTitle(page, "Wait your turn")).toBeFocused();
  // The control of the paragraph, the drawing and the board's three buttons come first.
  for (let stop = 0; stop < 6; stop++) await press("Tab");
  await expect(page.locator("summary", { hasText: "Under the hood" })).toBeFocused();
  await press("Enter");
  await expect(page.getByText("moves every other item")).toBeVisible();
  await expect(page.getByText("1 min read")).toBeVisible();

  const steps = page.getByRole("navigation", { name: "Steps" });
  await steps.getByRole("button").press("Enter");
  await steps.getByRole("button", { name: "Check yourself" }).press("Enter");
  await expect(stepTitle(page, "Check yourself")).toBeFocused();
  // Arrows that belong to a control do not leave the step.
  await page.getByRole("textbox").fill("ab");
  await press("ArrowLeft");
  await page.getByLabel("The one who came first").focus();
  await press("ArrowRight");
  await expect(stepTitle(page, "Check yourself")).toBeVisible();
  await stepTitle(page, "Check yourself").focus();
  await press("ArrowLeft");
  await expect(stepTitle(page, "Write it yourself")).toBeFocused();
});

test("Source shows its chapter and page, and links only what has an address", async ({ page }) => {
  await page.goto(lesson);
  await expect(page.getByText("chapter 2, p. 38")).toBeHidden();
  await page.locator("summary", { hasText: "Source" }).click();
  await expect(page.getByText("chapter 2, p. 38")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sample docs: queues" })).toHaveAttribute("href", "https://example.com/queues");
  await expect(page.getByRole("link", { name: "The Sample Handbook" })).toHaveCount(0);
});

const wide = {
  "Lessons/sample-wide/lesson.md": `---
id: sample-wide
title: A wide sample
summary: S
timeBox: 5
difficulty: 1
outcome: O
sources: []
---

## Wide

| ${"a long heading | ".repeat(8)}
|${"---|".repeat(8)}
| ${"cell | ".repeat(8)}

\`\`\`python
${"long_name = ".repeat(20)}1
\`\`\`

## Text before a board

${"Words that push the board down.\n\n".repeat(16)}
\`\`\`los:board
id: queue-flow
\`\`\`

## Broken board

Words stay.

\`\`\`los:board
id: not-there
\`\`\`

## After

The end.
`,
};

test("on a phone, wide tables scroll inside, Next goes to a board below the text, and a missing board does not block", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await withVaultFiles(page, wide, async () => {
    await page.goto("/lessons/sample-wide");
    const table = page.locator("[data-scrolls]").first();
    await expect(table).toHaveAttribute("tabindex", "0");
    expect(await table.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // Its arrow keys scroll it.
    await table.press("ArrowRight");
    await expect(page.getByText("Step 1 of 4")).toBeVisible();
    await next(page).click();

    // The first press goes to the board, so its first stage is seen.
    const drawing = page.getByRole("group", { name: "Drawing" });
    await expect(drawing).not.toBeInViewport();
    await next(page).click();
    await expect(drawing).toBeInViewport({ ratio: 1 });
    await expect(stage(page, "1 of 2")).toBeVisible();
    for (let press = 1; press <= 2; press++) await next(page).click();
    await expect(page.getByText("This board can’t be shown")).toBeVisible();
    await next(page).click();
    await expect(page.getByText("Step 4 of 4")).toBeVisible();
  });
});

test("the arrow keys play every stage of a board on a later step, and go back", async ({ page }) => {
  await withVaultFiles(page, sample("sample-keys", `## First\n\nText.\n\n## Board\n\n${boardBlock}\n## Last\n\nText.\n`), async () => {
    await page.goto("/lessons/sample-keys");
    await page.waitForLoadState("networkidle");
    const press = (key: string) => page.keyboard.press(key);
    await press("ArrowRight");
    await expect(stage(page, "1 of 2")).toBeVisible();
    await press("ArrowRight");
    await expect(stage(page, "2 of 2")).toBeVisible();
    await press("ArrowLeft");
    await expect(stage(page, "1 of 2")).toBeVisible();
    await expect(stepTitle(page, "Board")).toBeVisible();
    await press("ArrowRight");
    await expect(stage(page, "2 of 2")).toBeVisible();
    await press("ArrowRight");
    await expect(stepTitle(page, "Last")).toBeFocused();
    await press("ArrowLeft");
    await expect(stage(page, "1 of 2")).toBeVisible();
    await press("ArrowLeft");
    await expect(stepTitle(page, "First")).toBeFocused();
  });
});

for (const way of ["button", "arrow keys"] as const) {
  test(`with the ${way}, a visual out of view is brought back before anything moves`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const sceneBlock = '```los:scene\ntype: tokenizer\nprops: { text: "a scene" }\n```\n';
    const steps = `## Board\n\n${boardBlock}\n${longText}\n## Scene\n\n${longText}\n${sceneBlock}\n## Last\n\nText.\n`;
    const goOn = () => (way === "button" ? next(page).click() : page.keyboard.press("ArrowRight"));
    const back = () => (way === "button" ? previous(page).click() : page.keyboard.press("ArrowLeft"));
    const toEnd = () => page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
    await withVaultFiles(page, sample("sample-view", steps), async () => {
      await page.goto("/lessons/sample-view");
      await page.waitForLoadState("networkidle");
      const drawing = page.getByRole("group", { name: "Drawing" });
      await toEnd();
      await expect(drawing).not.toBeInViewport();
      await goOn();
      await expect(drawing).toBeInViewport({ ratio: 1 });
      await expect(stage(page, "1 of 2")).toBeVisible();
      await goOn();
      await expect(stage(page, "2 of 2")).toBeVisible();
      await toEnd();
      await expect(drawing).not.toBeInViewport();
      await back();
      await expect(drawing).toBeInViewport({ ratio: 1 });
      await expect(stage(page, "2 of 2")).toBeVisible();
      await back();
      await expect(stage(page, "1 of 2")).toBeVisible();
      for (let press = 1; press <= 2; press++) await goOn();

      await expect(stepTitle(page, "Scene")).toBeFocused();
      const shown = scene(page);
      // Only a scene that has come counts as seen.
      await expect(page.getByText("o200k_base")).toBeAttached();
      await expect(shown).not.toBeInViewport();
      await goOn();
      await expect(shown).toBeInViewport({ ratio: 0.5 });
      await expect(stepTitle(page, "Scene")).toBeAttached();
      // Once seen, it does not hold the learner back again.
      await page.evaluate(() => { window.scrollTo(0, 0); });
      await expect(shown).not.toBeInViewport();
      await goOn();
      await expect(stepTitle(page, "Last")).toBeFocused();
    });
  });
}

test("arrow keys inside a control that uses them never move the lesson", async ({ page }) => {
  const wideStep = `## Wide\n\n| ${"a long heading | ".repeat(12)}\n|${"---|".repeat(12)}\n| ${"cell | ".repeat(12)}\n\n\`\`\`python\n${"long_name = ".repeat(40)}1\n\`\`\`\n`;
  await withVaultFiles(page, sample("sample-arrows", `## First\n\nText.\n\n${wideStep}\n## Last\n\nText.\n`), async () => {
    await page.goto("/lessons/sample-arrows");
    await goToStep(page, 2);
    const stays = async (control: Locator) => {
      await control.focus();
      for (const key of ["ArrowRight", "ArrowLeft", "ArrowLeft"]) await page.keyboard.press(key);
      await expect(stepTitle(page, "Wide")).toBeVisible();
    };
    for (const scroller of await page.locator("[data-scrolls]").all()) {
      await expect(scroller).toHaveAttribute("tabindex", "0");
      await stays(scroller);
    }
    await page.locator("main").evaluate((main) => {
      main.insertAdjacentHTML("beforeend", '<div role="tablist"><button role="tab">A tab</button></div>');
    });
    await stays(page.getByRole("tab"));
  });
  await page.goto(lesson);
  await goToStep(page, 4);
  await page.getByRole("tab", { name: "Solution" }).click();
  for (const control of [editor(page), page.getByRole("tab", { name: "Solution" }), page.getByRole("tabpanel", { name: "Solution" })]) {
    await control.focus();
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowLeft"]) await page.keyboard.press(key);
    await expect(stepTitle(page, "Write it yourself")).toBeVisible();
  }
});

test("arrow keys in the scene's text field and in its focused drawing stay there", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 2);
  await page.getByRole("button", { name: "See how it was cut" }).click();
  for (const control of [scene(page).getByRole("textbox"), scene(page).getByRole("group", { name: "Drawing" })]) {
    await control.focus();
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowLeft"]) {
      await page.keyboard.press(key);
      await expect(page.getByText("Step 2 of 5")).toBeVisible();
    }
    await expect(control).toBeFocused();
  }
  // Its buttons have no use for them.
  await page.getByRole("button", { name: "Next merge" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
});

test("a scene and its data load only on the step that shows it", async ({ page }) => {
  // Only the tokenizer's data is a script this large.
  const large: string[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith(".js")) return;
    void response.body().then((body) => body.length > 500_000 && large.push(response.url()), () => undefined);
  });
  await page.goto(lesson);
  for (const step of [3, 4, 5, 1]) {
    await goToStep(page, step);
    await page.waitForLoadState("networkidle");
    await expect(scene(page)).toHaveCount(0);
  }
  expect(large).toEqual([]);
  await goToStep(page, 2);
  await expect(page.getByText("o200k_base")).toBeVisible();
  await expect.poll(() => large.length).toBe(1);
  await goToStep(page, 3);
  await expect(scene(page)).toHaveCount(0);
});

test("on a phone, a scene that still loads below the text does not count as seen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  const steps = `## First\n\nText.\n\n## Scene\n\n${"Words above it.\n\n".repeat(13)}\`\`\`los:scene\ntype: tokenizer\nprops: { text: "a scene" }\n\`\`\`\n\n## Last\n\nText.\n`;
  await withVaultFiles(page, sample("sample-slow", steps), async () => {
    await page.goto("/lessons/sample-slow");
    await page.waitForLoadState("networkidle");
    await page.route("**/_next/static/**/*.js", async (route) => {
      await released;
      await route.continue();
    });
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Getting the scene…")).toBeInViewport({ ratio: 1 });
    release(undefined);
    await expect(page.getByText("o200k_base")).toBeAttached();
    await expect(scene(page)).not.toBeInViewport({ ratio: 0.4 });
    await page.keyboard.press("ArrowRight");
    await expect(scene(page)).toBeInViewport({ ratio: 0.5 });
    await page.keyboard.press("ArrowRight");
    await expect(stepTitle(page, "Last")).toBeFocused();
  });
});

test("a place that cannot be saved on the last step is saved by Try again", async ({ page }) => {
  await withVaultFiles(page, sample("sample-unsaved", "## First\n\nText.\n\n## Last\n\nText.\n"), async () => {
    await page.goto("/lessons/sample-unsaved");
    await page.waitForLoadState("networkidle");
    await failSaves(page);
    await next(page).click();
    await expect(page.getByText("Your place could not be saved.")).toBeVisible();
    const again = page.getByRole("button", { name: "Try again" });
    await again.click();
    await expect(again).toBeVisible();
    await letSavesPass(page);
    await again.click();
    await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
    await expect(page.getByText("could not be saved")).toHaveCount(0);
    // The message leaves no empty box behind.
    await expect(page.locator("[data-bar] [role=status]")).toHaveCSS("padding-top", "0px");
  });
});

test("an exercise result that cannot be saved stays known until Try again saves it", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(lesson);
  await goToStep(page, 4);
  await failSaves(page, /durationMs/);
  await editor(page).fill(rightCode);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("All 2 tests pass", { timeout: 30_000 });
  const message = page.getByText("Your progress on the exercise could not be saved.");
  await expect(message).toBeVisible();
  // It passed all the same, so going on is the next thing to do. Saving the place does not hide the message.
  await expect(mainButtons(page)).toHaveText(["Next step"]);
  await next(page).click();
  await expect(page.getByRole("heading", { name: "1 exercise and 3 questions left" })).toBeVisible();
  await expect(message).toBeVisible();
  await letSavesPass(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "3 questions left" })).toBeVisible();
  await expect(message).toHaveCount(0);
  expect(errors).toEqual([]);
});

const oldSteps = `## First\n\n${questionBlock("old")}\n## Last\n\nText.\n`;

test("a question that changed while the lesson was open says so, and the lesson opens again", async ({ page, context }) => {
  const other = await context.newPage();
  await withVaultFiles(page, sample("sample-changed", oldSteps), async () => {
    await page.goto("/lessons/sample-changed");
    await page.waitForLoadState("networkidle");
    await withVaultFiles(other, sample("sample-changed", oldSteps.replace("old", "new")), async () => {
      await page.getByLabel("old").check();
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.getByText("This lesson has changed.")).toBeVisible();
      await page.getByRole("button", { name: "Open it again" }).click();
      await expect(page.getByLabel("new")).toBeVisible();
      await expect(page.getByText("This lesson has changed.")).toHaveCount(0);
    });
  });
});

test("a lesson that got another step while it was open does not end in nothing", async ({ page, context }) => {
  const other = await context.newPage();
  await withVaultFiles(page, sample("sample-longer", oldSteps), async () => {
    await page.goto("/lessons/sample-longer");
    await page.waitForLoadState("networkidle");
    await withVaultFiles(other, sample("sample-longer", `${oldSteps}\n## Added\n\nMore.\n`), async () => {
      await next(page).click();
      await expect(page.getByText("This lesson has changed.")).toBeVisible();
      // Its question is not all that is left.
      await expect(page.getByRole("heading", { name: "1 question left" })).toHaveCount(0);
      await expect(mainButtons(page)).toHaveText(["Open it again"]);
      await page.getByRole("button", { name: "Open it again" }).click();
      await expect(page.getByText("Step 2 of 3")).toBeVisible();
    });
  });
});

/** Passes the exercise of the fixture lesson while its save fails. */
async function passUnsaved(page: Page) {
  await page.goto(lesson);
  await goToStep(page, 4);
  await failSaves(page, /durationMs/);
  await editor(page).fill(rightCode);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("All 2 tests pass", { timeout: 30_000 });
}
const attempts = () => databaseQuery("select passed from exercise_attempt");

test("a changed lesson does not hide unsaved work, and opens again only once that is saved", async ({ page, context }) => {
  test.slow();
  const other = await context.newPage();
  const file = "Lessons/how-queues-work/lesson.md";
  const text = await readFile(`fixtures/vault/${file}`, "utf8");
  await passUnsaved(page);
  const unsaved = page.getByText("Your progress on the exercise could not be saved.");
  await expect(unsaved).toBeVisible();
  try {
    await withVaultFiles(other, { [file]: text.replaceAll("The one who came first", "The first one") }, async () => {
      await next(page).click();
      await page.getByLabel("The one who came first").check();
      await page.getByRole("region", { name: "Three people join a queue." }).getByRole("button", { name: "Check" }).click();
      const again = page.getByRole("button", { name: "Open it again" });
      await expect(again).toBeVisible();
      await expect(unsaved).toBeVisible();
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

      // Still no connection: the page stays, with what is not saved.
      await page.evaluate(() => { Object.assign(window, { isSamePage: true }); });
      const refused = page.waitForEvent("requestfailed");
      await again.click();
      await refused;
      await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
      await expect(unsaved).toBeVisible();
      expect(await page.evaluate(() => "isSamePage" in window)).toBe(true);
      expect(await attempts()).toEqual([]);

      await letSavesPass(page);
      await again.click();
      await expect.poll(() => page.evaluate(() => "isSamePage" in window).catch(() => true)).toBe(false);
      expect(await attempts()).toEqual([{ passed: true }]);
      await expect(page.getByText("This lesson has changed.")).toHaveCount(0);
    });
  } finally {
    // The fixture is a file that all tests share.
    await withVaultFiles(other, {}, async () => {
      await writeFile(path.join(process.env["E2E_VAULT"] ?? "", file), text);
    });
  }
});

test("work whose save fails after the learner left is saved once more", async ({ page }) => {
  test.slow();
  await page.goto(lesson);
  await goToStep(page, 4);
  await expect(page.getByText(/Getting Python ready|Starting Python/)).toBeHidden({ timeout: 30_000 });
  const { promise: hasLeft, resolve: leave } = Promise.withResolvers<undefined>();
  let sent = 0;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || !(request.postData() ?? "").includes('durationMs') || ++sent > 1) return route.fallback();
    await hasLeft;
    return route.abort();
  });
  await editor(page).fill(rightCode);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("All 2 tests pass");
  await page.getByRole("link", { name: "Learning OS" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  leave(undefined);
  await expect.poll(attempts).toEqual([{ passed: true }]);
  expect(sent).toBe(2);
});

test("on the last step, Next goes away once the board has shown everything", async ({ page }) => {
  await withVaultFiles(page, sample("sample-board-end", `## First\n\nText.\n\n## Board\n\n${boardBlock}`), async () => {
    await page.goto("/lessons/sample-board-end");
    await page.waitForLoadState("networkidle");
    await goToStep(page, 2);
    await next(page).press("Enter");
    await expect(stage(page, "2 of 2")).toBeVisible();
    await expect(next(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next scene" })).toHaveAttribute("aria-disabled", "true");
    // The button took no focus with it, and the right arrow has nothing left to do.
    await expect(page.locator("main :focus")).toHaveCount(1);
    await page.evaluate(() => {
      window.addEventListener("keydown", (event) => { Object.assign(window, { wasUsed: event.defaultPrevented }); });
    });
    await page.keyboard.press("ArrowRight");
    expect(await page.evaluate(() => (window as unknown as { wasUsed: boolean }).wasUsed)).toBe(false);
    await page.keyboard.press("ArrowLeft");
    await expect(stage(page, "1 of 2")).toBeVisible();
    await expect(next(page)).toBeVisible();
  });
});

test("on a phone, a scene whose data still loads does not count as seen, and does not hold the learner", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const sceneStep = (title: string) => `## ${title}\n\n${"Words above it.\n\n".repeat(14)}\`\`\`los:scene\ntype: tokenizer\nprops: { text: "a scene" }\n\`\`\`\n\n`;
  await withVaultFiles(page, sample("sample-data", `## First\n\nText.\n\n${sceneStep("Scene")}## Last\n\nText.\n`), async () => {
    const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
    // Only the data is held back, so that the scene itself draws.
    await page.route("**/_next/static/**/*.js", async (route) => {
      const response = await route.fetch();
      const body = await response.body();
      if (body.length > 500_000) await released;
      await route.fulfill({ response, body });
    });
    const getting = page.getByText("Getting the tokenizer.");
    const toTop = () => page.evaluate(() => { window.scrollTo(0, 0); });
    await page.goto("/lessons/sample-data");
    await page.waitForLoadState("networkidle");
    await next(page).click();
    await expect(getting).toBeAttached();
    await toTop();
    await expect(scene(page)).not.toBeInViewport();
    // The first press goes to it, the second goes on although it still loads.
    await next(page).click();
    await expect(getting).toBeInViewport();
    await expect(stepTitle(page, "Scene")).toBeAttached();
    await next(page).click();
    await expect(stepTitle(page, "Last")).toBeFocused();

    // Shown only while it loaded, it was not seen: it is brought back when it has come.
    await previous(page).click();
    await toTop();
    await next(page).click();
    await expect(getting).toBeInViewport();
    await toTop();
    await expect(scene(page)).not.toBeInViewport();
    release(undefined);
    await expect(page.getByText("o200k_base")).toBeAttached();
    await next(page).click();
    await expect(scene(page)).toBeInViewport({ ratio: 0.5 });
    await next(page).click();
    await expect(stepTitle(page, "Last")).toBeFocused();
  });
});

test("at 1280px, a line of 80 characters fits the editor, and the whole of it shows in the solution", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const line = `x = "${"a".repeat(75)}"`;
  const exercise = `\`\`\`los:exercise\nid: sample-width\ntitle: Wide\nprompt: Do it.\nstarter: '${line}'\ntests: [{ name: works, code: assert x }]\nsolution: '${line}'\n\`\`\`\n`;
  await withVaultFiles(page, sample("sample-width", `## Wide\n\n${exercise}`), async () => {
    await page.goto("/lessons/sample-width");
    await page.getByRole("tab", { name: "Solution" }).click();
    const solution = page.getByRole("tabpanel", { name: "Solution" });
    await expect(solution).toContainText(line);
    await expect(editor(page)).toContainText(line);
    for (const box of [page.locator(".cm-scroller"), solution, solution.locator("pre")]) {
      expect(await box.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
});

test("at 375px, short inline code stays on one line, and long inline code wraps", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // The words in front grow, so that the code meets the end of the line in one of them.
  const short = Array.from({ length: 30 }, (_, n) => `${"i".repeat(n + 1)} words before \` unbelievable\` and after.`).join("\n\n");
  const long = `Call \`${"a_long_name(with, arguments) ".repeat(5)}\` now.`;
  await withVaultFiles(page, sample("sample-code", `## Code\n\n${short}\n\n${long}\n`), async () => {
    await page.goto("/lessons/sample-code");
    const lines = await page.locator(".prose code").evaluateAll((all) => all.map((code) => code.getClientRects().length));
    expect(lines.slice(0, -1)).toEqual(Array.from({ length: 30 }, () => 1));
    expect(lines.at(-1)).toBeGreaterThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}px, Next stays at the same place on every step`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await withVaultFiles(page, sample("sample-bar", `## Short\n\nText.\n\n## Long\n\n${longText}\n## Short again\n\nText.\n\n## Last\n\nText.\n`), async () => {
      await page.goto("/lessons/sample-bar");
      await page.waitForLoadState("networkidle");
      const place = async () => (await next(page).boundingBox())?.y ?? NaN;
      const first = await place();
      for (const title of ["Long", "Short again"]) {
        await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
        expect(Math.abs((await place()) - first), `at the end of the step before ${title}`).toBeLessThan(1);
        await next(page).click();
        await expect(stepTitle(page, title)).toBeFocused();
        expect(Math.abs((await place()) - first), title).toBeLessThan(1);
        await expect(page.getByRole("banner")).not.toBeInViewport();
      }
    });
  });

  test(`at ${width}px, every stage shows the board's title whole or not at all`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const boards = ["agent-loop", "two-searches", "queue-flow"];
    const steps = boards.map((id) => `## The ${id}\n\n${boardBlock.replace("queue-flow", id)}\n`).join("");
    await withVaultFiles(page, sample("sample-titles", steps), async () => {
      await page.goto("/lessons/sample-titles");
      await page.waitForLoadState("networkidle");
      /** The board's title is the first text of the drawing. */
      const title = () =>
        page.getByRole("group", { name: "Drawing" }).evaluate(async (view) => {
          for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
          const text = view.querySelector("svg text");
          if (!text || getComputedStyle(text).visibility === "hidden") return "hidden";
          const [box, seen] = [text.getBoundingClientRect(), view.getBoundingClientRect()];
          if (box.bottom <= seen.top || box.top >= seen.bottom || box.right <= seen.left || box.left >= seen.right) return "out of view";
          return box.left >= seen.left - 1 && box.right <= seen.right + 1 && box.top >= seen.top - 1 && box.bottom <= seen.bottom + 1 ? "whole" : "cut";
        });
      const shown: string[] = [];
      for (const [index, id] of boards.entries()) {
        await goToStep(page, index + 1);
        const stages = Number((await page.getByText(/^Scene 1 of \d$/).textContent())?.slice(-1));
        // On a phone the board's words may start behind the bar, and the first press would only bring them up.
        await page.getByRole("region", { name: /^Board:/ }).evaluate((board) => { board.scrollIntoView({ block: "start" }); });
        await expect(next(page)).not.toHaveText("See the board");
        for (let at = 1; at <= stages; at++) {
          await expect(stage(page, `${at} of ${stages}`)).toBeVisible();
          await expect.poll(title, `${id}, stage ${at}`).not.toBe("cut");
          shown.push(await title());
          if (at < stages) await next(page).click();
        }
        await page.getByRole("button", { name: "Whole map" }).click();
        // The map opens large enough to read, so a long title is moved over like the rest of it.
        await page.getByRole("button", { name: "Fit", exact: true }).press("Enter");
        await expect.poll(title, `${id}, whole map`).toBe("whole");
      }
      // Where there is room for it next to what is new, it shows.
      if (width === 1280) expect(shown.slice(0, 2)).toEqual(["whole", "whole"]);
    });
  });
}

test("on a phone, right-to-left items, cells and quotes stay in the text column", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const text = "- An item\n- یک مورد فارسی\n\n1. One\n2. دو\n\n> یک نقل قول\n\n| Word | واژه |\n|---|---|\n| queue | صف |\n";
  await withVaultFiles(page, sample("sample-rtl", `## Lists\n\n${text}`), async () => {
    await page.goto("/lessons/sample-rtl");
    const items = await page.locator(".prose li").evaluateAll((all) =>
      all.map((item) => {
        const [column, box] = [item.closest(".prose")?.getBoundingClientRect(), item.getBoundingClientRect()];
        const isRtl = getComputedStyle(item).direction === "rtl";
        // The room for the item's mark, in front of its text.
        return { isRtl, room: Math.round(isRtl ? (column?.right ?? 0) - box.right : box.left - (column?.left ?? 0)) };
      }),
    );
    expect(items.map(({ isRtl }) => isRtl)).toEqual([false, true, false, true]);
    expect(new Set(items.map(({ room }) => room)).size).toBe(1);
    const side = (locator: Locator, property: string) => locator.evaluate((element, name) => parseFloat(getComputedStyle(element).getPropertyValue(name)), property);
    expect(await side(page.locator(".prose blockquote p"), "border-right-width")).toBe(3);
    expect(await side(page.locator(".prose td").last(), "padding-right")).toBe(0);
  });
});

test("the bar with Next never covers the control that has the focus", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 500 });
  await page.goto(lesson);
  for (const step of [1, 2, 4, 5]) {
    await goToStep(page, step);
    await expect(page.locator(".cm-editor")).toHaveCount(step === 4 ? 1 : 0);
    // What still loads would push the focused control down.
    if (step === 2) await expect(page.getByText("o200k_base")).toBeVisible();
    const covered: string[] = [];
    for (let press = 0; press < 25; press++) {
      await page.keyboard.press("Tab");
      if (await editor(page).evaluateAll((found) => found.includes(document.activeElement as HTMLElement))) await page.keyboard.press("Escape");
      covered.push(
        ...(await page.evaluate(() => {
          const [focused, bar] = [document.activeElement, document.querySelector("[data-bar]")];
          if (!focused || !bar || bar.contains(focused) || !document.querySelector("main")?.contains(focused)) return [];
          // In the editor it is the line with the cursor that has to show.
          const { top, bottom } = (focused.querySelector(".cm-activeLine") ?? focused).getBoundingClientRect();
          const limit = bar.getBoundingClientRect().top;
          // What is higher than the space above the bar can only show its beginning.
          return bottom > limit + 1 && top > 1 ? [`${focused.outerHTML.slice(0, 80)}: ${bottom} under ${limit}`] : [];
        })),
      );
      if (await next(page).or(page.getByRole("link", { name: "Learning OS" })).evaluateAll((found) => found.includes(document.activeElement as HTMLElement))) break;
    }
    expect(covered, `step ${step}`).toEqual([]);
  }
  // The bar itself always shows: going to its button does not move the page.
  await goToStep(page, 5);
  const scrolled = () => page.evaluate(() => window.scrollY);
  const before = await scrolled();
  await previous(page).focus();
  expect(await scrolled()).toBe(before);
});

test("long words without a space fit a phone", async ({ page }) => {
  const long = "Donaudampfschifffahrtsgesellschaft".repeat(3);
  await page.setViewportSize({ width: 375, height: 812 });
  await withVaultFiles(page, sample("sample-long", `## ${long}\n\n${questionBlock("a", long, long)}`, long), async () => {
    await page.goto("/lessons/sample-long");
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    expect(await width()).toBeLessThanOrEqual(375);
    await page.getByLabel("other").check();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText("That’s right")).toBeVisible();
    expect(await width()).toBeLessThanOrEqual(375);
    await page.getByRole("navigation", { name: "Steps" }).getByRole("button").click();
    expect(await width()).toBeLessThanOrEqual(375);
  });
});

test("Previous is off at the very start of a lesson, until its board has moved", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(lesson);
  await expect(previous(page)).toHaveAttribute("aria-disabled", "true");
  await next(page).click();
  await expect(previous(page)).toHaveAttribute("aria-disabled", "false");
  await previous(page).click();
  await expect(previous(page)).toHaveAttribute("aria-disabled", "true");
});

test("a short answer keeps its words while Compare waits, and a missing model answer is named", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 5);
  await page.waitForLoadState("networkidle");
  const short = page.getByRole("region", { name: "Why does a queue feel fair?" });
  const text = short.getByRole("textbox");
  await failSaves(page);
  await text.fill("Everyone waits");
  await short.getByRole("button", { name: "Compare" }).click();
  await expect(short.getByText("The model answer could not be loaded. Try once more.")).toBeVisible();
  await letSavesPass(page);

  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  await page.route("**/lessons/**", async (route) => {
    await released;
    await route.continue();
  });
  await short.getByRole("button", { name: "Compare" }).click();
  await expect(text).toHaveAttribute("readonly");
  await text.press("End");
  await page.keyboard.type(" and more");
  await expect(text).toHaveValue("Everyone waits");
  release(undefined);
  await expect(short.getByText("Nobody can be overtaken")).toBeVisible();
  await expect(short.getByText("Everyone waits")).toBeVisible();
});

test("with several exercises left, the end asks for each and claims nothing else", async ({ page }) => {
  const steps = `## One\n\n${exerciseBlock("sample-one", "First task")}\n## Two\n\n${exerciseBlock("sample-two", "Second task")}\n## Last\n\nText.\n`;
  await withVaultFiles(page, sample("sample-several", steps), async () => {
    await page.goto("/lessons/sample-several");
    await goToStep(page, 3);
    await expect(page.getByRole("heading", { name: "2 exercises left" })).toBeVisible();
    await expect(page.getByText("Pass each exercise or skip it for now. Then the lesson is done.")).toBeVisible();
    await page.getByRole("button", { name: "Second task Exercise, step 2" }).click();
    await expect(stepTitle(page, "Two")).toBeFocused();
  });
});

test("an exercise on the last step makes the lesson done right there", async ({ page }) => {
  await withVaultFiles(page, sample("sample-ending", `## First\n\nText.\n\n## Try it\n\n${exerciseBlock("sample-last", "Last task")}`), async () => {
    await page.goto("/lessons/sample-ending");
    await goToStep(page, 2);
    await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
    await expect(mainButtons(page)).toHaveText(["Run tests"]);
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
    await expect(mainButtons(page)).toHaveText(["Go to Today"]);
  });
});

test("on a phone, what a run says shows above the bar without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(lesson);
  await goToStep(page, 4);
  await expect(page.getByText(/Getting Python ready|Starting Python/)).toBeHidden({ timeout: 30_000 });
  // Not a real click, before which Playwright may scroll by itself.
  await page.getByRole("button", { name: "Run tests" }).dispatchEvent("click");
  await expect(panel(page)).toContainText("Fix this one first");
  const covered = () =>
    page.evaluate(() => {
      const bottom = document.querySelector("section [role=status]")?.getBoundingClientRect().bottom ?? Infinity;
      return bottom - (document.querySelector("[data-bar]")?.getBoundingClientRect().top ?? 0);
    });
  await expect.poll(covered).toBeLessThanOrEqual(0);
});

for (const width of [375, 1280]) {
  test(`every step fits ${width}px and passes axe in both themes`, async ({ page }) => {
    test.slow();
    // Tall, because axe skips what the bar with Next covers.
    await page.setViewportSize({ width, height: 2400 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const table of ["lesson_progress", "skipped_exercise", "question_answer"]) await databaseQuery(`delete from ${table}`);
      await page.goto(lesson);
      for (const step of [1, 2, 3, 5, 4, 5]) {
        await goToStep(page, step);
        const isSkipped = (await databaseQuery("select from skipped_exercise")).length > 0;
        if (step === 5) await expect(page.getByRole("heading", { name: isSkipped ? "Lesson done" : "left" })).toBeVisible();
        for (const fold of await page.locator("main summary:visible").all()) await fold.click();
        // Makes the lesson done, so that its last step shows that.
        if (step === 4) {
          await answerFixtureQuestions();
          await page.getByRole("tab", { name: "Solution" }).click();
          await page.getByRole("button", { name: "Skip for now" }).click();
          await expect.poll(() => databaseQuery("select exercise_id from skipped_exercise")).toHaveLength(1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect((await new AxeBuilder({ page }).analyze()).violations, `step ${step} in ${colorScheme}`).toEqual([]);
      }
    }
  });
}

const scenePart = "## First\n\nText.\n\n## Board\n\n" + boardBlock + "\n## Last\n\nText.\n";
const boardButton = (page: Page, name: string) => page.getByRole("region", { name: /^Board:/ }).getByRole("button", { name });

test("a board's own buttons move the lesson the way the bar does", async ({ page }) => {
  await withVaultFiles(page, sample("sample-own", scenePart), async () => {
    await page.goto("/lessons/sample-own");
    await page.waitForLoadState("networkidle");
    await expect(next(page)).toHaveText("Next step");
    await next(page).click();
    await expect(next(page)).toHaveText("Next scene");
    await boardButton(page, "Next scene").click();
    await expect(stage(page, "2 of 2")).toBeVisible();
    await expect(next(page)).toHaveText("Next step");
    await boardButton(page, "Previous scene").click();
    await expect(stage(page, "1 of 2")).toBeVisible();
    await boardButton(page, "Next scene").click();
    await boardButton(page, "Next step").click();
    await expect(stepTitle(page, "Last")).toBeFocused();
    await previous(page).click();
    await expect(stage(page, "1 of 2")).toBeVisible();
    await boardButton(page, "Previous step").click();
    await expect(stepTitle(page, "First")).toBeFocused();
  });
});

test("from the whole map, the last scene still goes to the next step in one press", async ({ page }) => {
  await withVaultFiles(page, sample("sample-map", scenePart), async () => {
    await page.goto("/lessons/sample-map");
    await page.waitForLoadState("networkidle");
    await next(page).click();
    await next(page).click();
    await expect(stage(page, "2 of 2")).toBeVisible();
    await boardButton(page, "Whole map").click();
    await expect(boardButton(page, "Back to scenes")).toBeFocused();
    await expect(next(page)).toHaveText("Next step");
    await next(page).click();
    await expect(stepTitle(page, "Last")).toBeFocused();
  });
});

const threeBoards = ["agent-loop", "two-searches", "queue-flow"];
/** What of the board is cut off by the top of the screen or the bar. */
const cutOff = (page: Page) =>
  page.getByRole("region", { name: /^Board:/ }).evaluate((board) => {
    const bar = document.querySelector("[data-bar]")?.getBoundingClientRect().top ?? 0;
    const count = [...board.querySelectorAll("p")].find((line) => /^Scene \d of \d$/.test(line.textContent));
    const parts = { drawing: board.querySelector("[role=group]"), buttons: count?.parentElement, words: [...board.querySelectorAll("[aria-live]")].at(-1) };
    return Object.entries(parts).flatMap(([name, part]) => {
      const { top, bottom } = part?.getBoundingClientRect() ?? { top: NaN, bottom: NaN };
      return top >= 0 && bottom <= bar + 1 ? [] : [`${name}: ${top} to ${bottom}, bar at ${bar}`];
    });
  });

for (const [width, height] of [[375, 667], [390, 664], [375, 812], [1280, 800]] as const) {
  test(`at ${width}x${height}, every scene shows its drawing, buttons and words together above the bar`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const steps = threeBoards.map((id, index) => `## The ${id}\n\n${"Words to read before it.\n\n".repeat(index * 3 + 1)}${boardBlock.replace("queue-flow", id)}\n`).join("");
    await withVaultFiles(page, sample("sample-together", steps), async () => {
      await page.goto("/lessons/sample-together");
      await page.waitForLoadState("networkidle");
      for (const [index, id] of threeBoards.entries()) {
        await goToStep(page, index + 1);
        const stages = Number((await page.getByText(/^Scene 1 of \d$/).textContent())?.slice(-1));
        if ((await cutOff(page)).length) {
          await expect(next(page)).toHaveText("See the board");
          await next(page).click();
        }
        for (let at = 1; at <= stages; at++) {
          await expect(stage(page, `${at} of ${stages}`)).toBeVisible();
          await expect.poll(() => cutOff(page), `${id}, scene ${at}`).toEqual([]);
          await expect(next(page)).toHaveCount(at === stages && index === 2 ? 0 : 1);
          if (at < stages) {
            await expect(next(page)).toHaveText("Next scene");
            await next(page).click();
          }
        }
        if (height > 700) await expect(page.getByText(/^Use the buttons/).filter({ visible: true })).toBeInViewport({ ratio: 1 });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  });
}

test("at 1280x800 a lesson that opens on a board shows its words at once, for every board", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const id of threeBoards) {
    await withVaultFiles(page, sample("sample-first", `## Board\n\nText.\n\n${boardBlock.replace("queue-flow", id)}\n## Last\n\nText.\n`), async () => {
      await page.goto("/lessons/sample-first");
      await page.waitForLoadState("networkidle");
      expect(await cutOff(page), id).toEqual([]);
      await expect(next(page)).toHaveText("Next scene");
    });
  }
});

for (const way of ["button", "arrow key"] as const) {
  test(`a lesson that opens on a board on a phone first shows scene 1 with its words, with the ${way}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(lesson);
    await page.waitForLoadState("networkidle");
    const goOn = () => (way === "button" ? next(page).click() : page.keyboard.press("ArrowRight"));
    await expect(next(page)).toHaveText("See the board");
    await goOn();
    await expect(stage(page, "1 of 2")).toBeVisible();
    await expect.poll(() => cutOff(page)).toEqual([]);
    await expect(next(page)).toHaveText("Next scene");
    await goOn();
    await expect(stage(page, "2 of 2")).toBeVisible();
    await expect.poll(() => cutOff(page)).toEqual([]);
  });
}

for (const [width, height] of [[667, 330], [740, 360]] as const) {
  test(`at ${width}x${height}, too low for a board and its words, every scene still shows its words`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    /** Whether the words show whole, and how much of the drawing does. */
    const seen = () =>
      page.getByRole("region", { name: /^Board:/ }).evaluate((board) => {
        const bar = document.querySelector("[data-bar]")?.getBoundingClientRect().top ?? 0;
        const words = [...board.querySelectorAll("[aria-live]")].at(-1)?.getBoundingClientRect() ?? new DOMRect(0, NaN);
        const drawing = board.querySelector("[role=group]")?.getBoundingClientRect() ?? new DOMRect(0, NaN);
        return { hasWords: words.top >= 0 && words.bottom <= bar + 1, hasDrawing: Math.min(drawing.bottom, bar) - Math.max(drawing.top, 0) >= drawing.height / 2 };
      });
    const steps = threeBoards.map((id) => `## The ${id}\n\nWords to read before it.\n\n${boardBlock.replace("queue-flow", id)}\n`).join("");
    await withVaultFiles(page, sample("sample-low", `${steps}## Last\n\nText.\n`), async () => {
      await page.goto("/lessons/sample-low");
      await page.waitForLoadState("networkidle");
      for (const [index, id] of threeBoards.entries()) {
        await goToStep(page, index + 1);
        const stages = Number((await page.getByText(/^Scene 1 of \d$/).textContent())?.slice(-1));
        // One press more than there are scenes, and the button says so.
        await expect(next(page)).toHaveText("See the board");
        await next(page).click();
        for (let at = 1; at <= stages; at++) {
          await expect(stage(page, `${at} of ${stages}`)).toBeVisible();
          await expect.poll(seen, `${id}, scene ${at}`).toEqual({ hasWords: true, hasDrawing: true });
          // The learner looks at the top of the drawing, or at what is below it. That costs no other press.
          await page.evaluate((by) => { window.scrollBy(0, by); }, at % 2 ? -60 : 90);
          await expect(next(page)).toHaveText(at < stages ? "Next scene" : "Next step");
          await next(page).click();
        }
        await expect(stepTitle(page, threeBoards[index + 1] ? `The ${threeBoards[index + 1]}` : "Last")).toBeFocused();
      }
    });
  });
}

test("on a wide screen the whole map takes the lesson's width and shows whole, and gives both back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const steps = threeBoards.map((id) => `## The ${id}\n\n${longText}\n${boardBlock.replace("queue-flow", id)}\n`).join("");
  await withVaultFiles(page, sample("sample-wide-map", steps), async () => {
    await page.goto("/lessons/sample-wide-map");
    await page.waitForLoadState("networkidle");
    const drawing = page.getByRole("group", { name: "Drawing" });
    for (const [index, id] of threeBoards.entries()) {
      await goToStep(page, index + 1);
      const before = await drawing.boundingBox();
      await page.evaluate(() => { window.scrollBy(0, 60); });
      const place = await page.evaluate(() => window.scrollY);
      await boardButton(page, "Whole map").press("Enter");
      const map = await drawing.evaluate((view) => {
        const svg = view.querySelector("svg");
        const scale = svg?.getScreenCTM()?.a ?? 0;
        const sizes = [...view.querySelectorAll("text")].map((text) => Number(text.getAttribute("font-size")) * scale);
        return { isWhole: view.scrollWidth <= view.clientWidth && view.scrollHeight <= view.clientHeight, smallest: Math.min(...sizes), width: view.getBoundingClientRect().width };
      });
      expect(map.isWhole, id).toBe(true);
      expect(map.smallest, id).toBeGreaterThanOrEqual(11.99);
      expect(map.width).toBeGreaterThan(1200);
      const [shown, bar, title] = [await drawing.boundingBox(), await page.locator("[data-bar]").boundingBox(), await stepTitle(page, `The ${id}`).boundingBox()];
      const bottom = (shown?.y ?? NaN) + (shown?.height ?? NaN);
      expect(shown?.y).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThan(bar?.y ?? 0);
      expect(title?.y).toBeGreaterThan(bottom);
      await expect(page.getByText(/^Drag/).filter({ visible: true })).toHaveCount(0);
      await boardButton(page, "Back to scenes").press("Enter");
      expect(await page.evaluate(() => window.scrollY)).toBe(place);
      expect((await drawing.boundingBox())?.width).toBeCloseTo(before?.width ?? 0, 0);
      expect((await stepTitle(page, `The ${id}`).boundingBox())?.x).toBeGreaterThan(800);
    }
  });
});

test("a board's own buttons bring a drawing back before its stage changes", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 500 });
  await withVaultFiles(page, sample("sample-hidden", `## Board\n\n${boardBlock}\n${longText}`), async () => {
    await page.goto("/lessons/sample-hidden");
    await page.waitForLoadState("networkidle");
    const drawing = page.getByRole("group", { name: "Drawing" });
    await boardButton(page, "Next scene").evaluate((button) => { button.scrollIntoView({ block: "start" }); });
    await expect(drawing).not.toBeInViewport();
    await boardButton(page, "Next scene").click();
    await expect(drawing).toBeInViewport({ ratio: 1 });
    await expect(stage(page, "1 of 2")).toBeVisible();
    await boardButton(page, "Next scene").click();
    await expect(stage(page, "2 of 2")).toBeVisible();
  });
});

test("arrow keys on the zoomed drawing of the whole map move over it, and elsewhere move the lesson", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(lesson);
  await page.waitForLoadState("networkidle");
  await boardButton(page, "Whole map").click();
  const drawing = page.getByRole("group", { name: "Drawing" });
  await drawing.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => drawing.evaluate((view) => view.scrollLeft)).toBeGreaterThan(10);
  await expect(boardButton(page, "Back to scenes")).toBeVisible();
  await boardButton(page, "Zoom in").focus();
  await page.keyboard.press("ArrowRight");
  await expect(stage(page, "2 of 2")).toBeVisible();
  // The button went away with the map, and the focus went to the drawing.
  await expect(drawing).toBeFocused();
});

test("after going back, the steps seen before stay marked, unlike those behind", async ({ page }) => {
  const id = "sample-going-back";
  const steps = ["One", "Two", "Three", "Four"].map((title) => `## ${title}\n\nText.\n`).join("\n");
  await withVaultFiles(page, sample(id, steps), async () => {
    await page.goto(`/lessons/${id}`);
    const looks = () => page.locator("nav[aria-label=Steps] [data-look]").evaluateAll((slabs) => slabs.map((slab) => slab.getAttribute("data-look")));
    await next(page).click();
    await next(page).click();
    await expect(stepTitle(page, "Three")).toBeVisible();
    await previous(page).click();
    await expect(stepTitle(page, "Two")).toBeVisible();
    expect(await looks()).toEqual(["past", "now", "seen", "ahead"]);
    await page.waitForLoadState("networkidle");
    await page.reload();
    await expect(stepTitle(page, "Two")).toBeVisible();
    expect(await looks()).toEqual(["past", "now", "seen", "ahead"]);
    if (process.env["SHOTS"]) {
      for (const [name, width, height] of [["wide", 1280, 800], ["phone", 375, 812]] as const) {
        await page.setViewportSize({ width, height });
        await page.screenshot({ path: `${process.env["SHOTS"]}/seen-${name}.png` });
      }
    }
  });
});

test("in the list of steps every number stays on one line", async ({ page }) => {
  const steps = Array.from({ length: 12 }, (_, index) => `## Sample step ${index + 1}\n\nText.\n`).join("\n");
  await withVaultFiles(page, sample("sample-twelve", steps), async () => {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/lessons/sample-twelve");
      const list = page.getByRole("navigation", { name: "Steps" });
      await list.getByRole("button", { name: "Step 1 of 12" }).click();
      const heights = await list.getByRole("listitem").evaluateAll((items) =>
        items.map((item) => item.querySelector("span")?.getBoundingClientRect().height),
      );
      expect(heights).toHaveLength(12);
      expect(new Set(heights).size, `${width}px: ${heights.join(", ")}`).toBe(1);
    }
  });
});

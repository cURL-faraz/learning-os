import { AxeBuilder } from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/how-queues-work";
const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true });
const previous = (page: Page) => page.getByRole("button", { name: "Previous", exact: true });
const stepTitle = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
/** What the eye should go to: at most one at a time. */
const mainButtons = (page: Page) => page.locator("main").locator("button, a").and(page.locator(".bg-focus"));
const panel = (page: Page) => page.getByRole("region", { name: "Exercise: Take the next item" });
const scene = (page: Page) => page.getByRole("region", { name: "Tokenizer" });
const editor = (page: Page) => page.getByRole("textbox", { name: "Your code" });
const stage = (page: Page, name: string) => page.getByText(name, { exact: true });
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

  // The board's two stages and its whole map come first, and then the next step.
  await expect(page.getByText("1 of 2", { exact: true })).toBeVisible();
  await next(page).click();
  await expect(page.getByText("2 of 2", { exact: true })).toBeVisible();
  await previous(page).click();
  await expect(page.getByText("1 of 2", { exact: true })).toBeVisible();
  await next(page).click();
  await next(page).click();
  await expect(page.getByText("Whole map", { exact: true }).last()).toBeVisible();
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
  await expect(mainButtons(page)).toHaveText(["Next"]);
  await expect.poll(() => databaseQuery("select passed from exercise_attempt order by attempted_at")).toEqual([{ passed: false }, { passed: true }]);
  await next(page).click();

  await expect(stepTitle(page, "Check yourself")).toBeFocused();
  await expect(next(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.getByText("You can say why a queue is fair")).toBeVisible();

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
  expect(await databaseQuery("select question_id, result, node_ids from question_answer order by answered_at")).toEqual([
    { question_id: "queue-order", result: "not-yet", node_ids: ["queues"] },
    { question_id: "queue-fair", result: "partly", node_ids: ["queues", "stacks"] },
  ]);

  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You are up to date");
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(page.getByRole("listitem").getByRole("button", { name: "Queues Done" })).toBeVisible();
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

test("with an exercise left, the end says so and leads to it", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 5);
  await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toHaveCount(0);
  await page.getByRole("button", { name: "Go to “Take the next item”" }).click();
  await expect(stepTitle(page, "Write it yourself")).toBeFocused();
  await expect(panel(page)).toContainText('take_next(["a", "b"])');

  // The solution counts too, and the lesson is done without a reload.
  await expect(mainButtons(page)).toHaveText(["Run tests"]);
  await page.getByRole("button", { name: "Show solution" }).click();
  await expect(mainButtons(page)).toHaveText(["Next"]);
  await next(page).click();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();

  // After a reload the panel reports the solution once more, which changes nothing.
  await page.reload();
  await goToStep(page, 4);
  await page.getByRole("button", { name: "Show solution" }).click();
  await goToStep(page, 5);
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.getByText("could not be saved")).toHaveCount(0);
});

test("the learner may go on from an exercise without doing it", async ({ page }) => {
  await page.goto(lesson);
  await goToStep(page, 4);
  await next(page).click();
  await expect(stepTitle(page, "Check yourself")).toBeFocused();
});

test("the whole lesson works with the keyboard alone", async ({ page }) => {
  await page.goto(lesson);
  await page.waitForLoadState("networkidle");
  const press = (key: string) => page.keyboard.press(key);
  for (const shown of ["2 of 2", "Whole map"]) {
    await press("ArrowRight");
    await expect(page.locator("main [aria-live] p").first()).toHaveText(shown);
  }
  await press("ArrowRight");
  await expect(stepTitle(page, "Spaces count")).toBeFocused();
  await press("ArrowLeft");
  await expect(stepTitle(page, "Wait your turn")).toBeFocused();
  await press("Tab");
  await press("Tab");
  await press("Tab");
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
    await expect(page.getByText("1 of 2", { exact: true })).toBeVisible();
    for (let press = 1; press <= 3; press++) await next(page).click();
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
    await expect(page.getByRole("button", { name: "Whole map" })).toHaveAttribute("aria-pressed", "true");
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
      for (let press = 1; press <= 3; press++) await goOn();

      await expect(stepTitle(page, "Scene")).toBeFocused();
      const shown = scene(page);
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
  await page.getByRole("button", { name: "Show solution" }).click();
  for (const control of [editor(page), page.getByRole("region", { name: "Solution" })]) {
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
  const steps = `## First\n\nText.\n\n## Scene\n\n${"Words above it.\n\n".repeat(10)}\`\`\`los:scene\ntype: tokenizer\nprops: { text: "a scene" }\n\`\`\`\n\n## Last\n\nText.\n`;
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
    await expect(page.getByText("next step")).toHaveCount(0);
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
  await expect(mainButtons(page)).toHaveText(["Next"]);
  await next(page).click();
  await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
  await expect(message).toBeVisible();
  await letSavesPass(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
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
      await expect(mainButtons(page)).toHaveText(["Open it again"]);
      await page.getByRole("button", { name: "Open it again" }).click();
      await expect(page.getByText("Step 2 of 3")).toBeVisible();
    });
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
    await expect(page.getByText("Pass each exercise or open its solution, and the lesson is done.")).toBeVisible();
    await expect(page.getByText("every step")).toHaveCount(0);
    await page.getByRole("button", { name: "Second task" }).click();
    await expect(stepTitle(page, "Two")).toBeFocused();
  });
});

test("an exercise on the last step makes the lesson done right there", async ({ page }) => {
  await withVaultFiles(page, sample("sample-ending", `## First\n\nText.\n\n## Try it\n\n${exerciseBlock("sample-last", "Last task")}`), async () => {
    await page.goto("/lessons/sample-ending");
    await goToStep(page, 2);
    await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
    await expect(mainButtons(page)).toHaveText(["Run tests"]);
    await page.getByRole("button", { name: "Show solution" }).click();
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
      await page.goto(lesson);
      for (let step = 1; step <= 5; step++) {
        await goToStep(page, step);
        if (step === 5) await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
        for (const fold of await page.locator("main summary").all()) await fold.click();
        // Makes the lesson done, so that its last step shows that.
        if (step === 4) await page.getByRole("button", { name: "Show solution" }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect((await new AxeBuilder({ page }).analyze()).violations, `step ${step} in ${colorScheme}`).toEqual([]);
      }
    }
  });
}

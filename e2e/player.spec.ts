import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/how-queues-work";
const next = (page: Page) => page.getByRole("button", { name: "Next", exact: true });
const previous = (page: Page) => page.getByRole("button", { name: "Previous", exact: true });
const stepTitle = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
const passExercise = () =>
  databaseQuery(
    "insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms) select id, 'how-queues-work', 'take-next', true, 5 from learner",
  );

test("the lesson goes from its first step to done, and a wrong answer does not block", async ({ page }) => {
  // Ticket 7's panel will make this attempt in the lesson itself.
  await passExercise();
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
  await next(page).click();
  await next(page).click();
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
  await expect(page.getByRole("region", { name: "Exercise: Take the next item" })).toContainText('take_next(["a", "b"])');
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

for (const width of [375, 1280]) {
  test(`every step fits ${width}px and passes axe in both themes`, async ({ page }) => {
    test.slow();
    await passExercise();
    // Tall, because axe skips what the bar with Next covers.
    await page.setViewportSize({ width, height: 2400 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(lesson);
      for (let step = 1; step <= 5; step++) {
        await goToStep(page, step);
        for (const fold of await page.locator("main summary").all()) await fold.click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect((await new AxeBuilder({ page }).analyze()).violations, `step ${step} in ${colorScheme}`).toEqual([]);
      }
    }
  });
}

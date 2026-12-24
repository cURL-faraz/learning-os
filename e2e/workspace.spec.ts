import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

// As long as a real lesson, because short texts hide mistakes in the layout.
const sentence = "A shop packs its boxes in the order in which the letters come in, and it writes each number down before it goes on. ";
const text = (start: string) => `${start} ${sentence.repeat(3)}\n\nThen the same thing happens again. ${sentence.repeat(2)}`;
/** About 70 words, above the panel. */
const INTRO = `Now it is your turn. ${sentence.repeat(3)}`;
const wrong = "def full_boxes(items, size):\n    return items % size  # the learner's own wrong try\n";
const right = "def full_boxes(items, size):\n    return items // size\n";
const files = {
  "Lessons/sample-workspace/lesson.md": `---
id: sample-workspace
title: How does a shop decide how many boxes it needs for a long day of letters?
summary: S
timeBox: 10
difficulty: 1
outcome: O
sources: []
---

## Why a shop that packs letters counts its boxes before the day begins

${text("The first idea.")}

## What a queue of waiting letters looks like when the shop opens late

${text("The second idea.")}

\`\`\`los:board
id: queue-flow
\`\`\`

## Write the function that counts how many of the boxes are really full

${INTRO}

\`\`\`los:exercise
id: sample-boxes
title: Count the boxes that are full at the end of the day
prompt: |
  ${sentence.repeat(2)}

  Write full_boxes(items, size). It returns how many boxes are full. A box that is only partly full does not count.

  Example: full_boxes(7, 3) returns 2, because the last letter lies in a box of its own.
starter: |
  def full_boxes(items, size):
      # Your code here
      return 0
tests:
  - { name: "fills every box when nothing is left over", code: "got = full_boxes(6, 3)\\nassert got == 2, f'6 items fill 2 boxes of 3, but got {got}'" }
  - { name: "leaves out the last box when it is only partly full", code: "got = full_boxes(7, 3)\\nassert got == 2, f'7 items fill 2 boxes of 3, but got {got}'" }
hints:
  - "Python has a division that leaves out the rest, and it is written with two signs."
solution: |
  def full_boxes(items, size):
      # Whole division leaves the rest out, so a box that is only partly full is never counted here.
      return items // size
\`\`\`

## What the shop does next

${text("The last idea.")}
`,
};

const editor = (page: Page) => page.getByRole("textbox", { name: "Your code" });
const runButton = (page: Page) => page.getByRole("button", { name: "Run tests" });
const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const tabPanel = (page: Page, name: string) => page.getByRole("tabpanel", { name });
const outcome = (page: Page) => page.getByRole("region", { name: /^Exercise:/ }).getByRole("status");
const attempts = (page: Page) => tabPanel(page, "Attempts").getByRole("listitem").filter({ has: page.locator("summary") });

async function openExercise(page: Page) {
  await page.goto("/lessons/sample-workspace");
  await goToStep(page, 3);
  await expect(editor(page)).toBeVisible();
}
async function run(page: Page, code: string, result: string) {
  await editor(page).fill(code);
  await runButton(page).click();
  await expect(outcome(page)).toContainText(result, { timeout: 30_000 });
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("fail and pass, then open the first attempt after a reload and on another device, and use its code", async ({ page, browser, baseURL }) => {
  test.slow();
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await tab(page, "Attempts").click();
    await expect(tabPanel(page, "Attempts")).toContainText("No attempts yet");
    await run(page, wrong, "0 of 2 tests pass");
    await expect(attempts(page)).toHaveCount(1);
    await run(page, right, "All 2 tests pass");
    await expect(attempts(page)).toHaveText([/^Passed · 2 of 2 tests/, /^Failed · 0 of 2 tests/]);
    await page.waitForLoadState("networkidle");
    // One from before code was saved.
    await databaseQuery("insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms, attempted_at) select id, 'sample-workspace', 'sample-boxes', false, 5, now() - interval '1 day' from learner");

    const phone = await browser.newContext({ ...(baseURL && { baseURL }), viewport: { width: 375, height: 812 } });
    await phone.addCookies(await page.context().cookies());
    await page.reload();
    for (const device of [page, await phone.newPage()]) {
      if (device !== page) await openExercise(device);
      await expect(editor(device)).toBeVisible();
      await tab(device, "Attempts").click();
      await expect(attempts(device)).toHaveCount(3);
      await attempts(device).nth(2).locator("summary").click();
      await expect(attempts(device).nth(2)).toContainText("was not saved");
      await attempts(device).nth(1).locator("summary").click();
      await expect(attempts(device).nth(1)).toContainText("the learner's own wrong try");
      await expect(attempts(device).nth(1)).toContainText("6 items fill 2 boxes of 3, but got 0");
    }
    await phone.close();

    await editor(page).fill("mine = 1");
    await attempts(page).nth(1).getByRole("button", { name: "Use this code" }).click();
    await expect(editor(page)).toContainText("the learner's own wrong try");
    // Another attempt does not take the place of what the learner wrote.
    await attempts(page).nth(0).locator("summary").click();
    await attempts(page).nth(0).getByRole("button", { name: "Use this code" }).click();
    await expect(editor(page)).toContainText("items // size");
    await page.getByRole("button", { name: "Bring my code back" }).click();
    await expect(editor(page)).toHaveText("mine = 1");

    // The same code changes nothing. Other code makes the old result go, which was not about it.
    await run(page, right, "All 2 tests pass");
    await attempts(page).nth(0).locator("summary").click();
    await attempts(page).nth(0).getByRole("button", { name: "Use this code" }).click();
    await expect(outcome(page)).toContainText("All 2 tests pass");
    await expect(page.getByRole("button", { name: "Reset to starter" })).toBeVisible();
    await attempts(page).nth(2).getByRole("button", { name: "Use this code" }).click();
    await expect(outcome(page)).toBeEmpty();

    // What the learner wrote is still there after a reload, and after another step.
    await page.reload();
    await expect(editor(page)).toContainText("the learner's own wrong try");
    await goToStep(page, 1);
    await goToStep(page, 3);
    await page.getByRole("button", { name: "Bring my code back" }).click();
    await expect(editor(page)).toContainText("items // size");
    await expect(page.getByRole("button", { name: "Reset to starter" })).toBeVisible();
  });
});

test("attempts are in the order of their time, also with one from another tab, and say when their results cannot be read", async ({ page }) => {
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await run(page, wrong, "0 of 2 tests pass");
    await expect.poll(() => databaseQuery("select id from exercise_attempt")).toHaveLength(1);
    await databaseQuery("insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms, attempted_at, code, results) select id, 'sample-workspace', 'sample-boxes', true, 5, now() + interval '1 minute', 'other_tab = 1', '{}' from learner");
    await tab(page, "Attempts").click();
    await expect(attempts(page)).toHaveText([/^Passed/, /^Failed/]);
    await attempts(page).first().locator("summary").click();
    await expect(attempts(page).first()).toContainText("The results of this attempt could not be read.");
    await expect(attempts(page).first()).toContainText("other_tab = 1");
  });
});

test("the task comes before the editor, and on a phone the editor is one press away from a long tab", async ({ page }) => {
  await withVaultFiles(page, files, async () => {
    for (const [width, height] of [[1280, 800], [375, 812]] as const) {
      await page.setViewportSize({ width, height });
      await openExercise(page);
      const order = await page.locator("[role=tablist], [role=tabpanel]:not([hidden]), .cm-content, [role=status]:not([hidden] *)").evaluateAll((all) =>
        all.map((element) => element.getAttribute("role")),
      );
      expect(order.slice(0, 4)).toEqual(["tablist", "tabpanel", "textbox", "status"]);
      const toEditor = page.getByRole("button", { name: "Go to the editor" });
      if (width === 1280) {
        await expect(toEditor).toBeHidden();
        continue;
      }
      await tab(page, "Theory").click();
      for (const fold of await tabPanel(page, "Theory").locator("summary").all()) await fold.click();
      await page.getByRole("button", { name: "Go to step 2" }).scrollIntoViewIfNeeded();
      await expect(page.getByRole("tablist")).not.toBeInViewport();
      await expect(toEditor).toBeInViewport({ ratio: 1 });
      await toEditor.click();
      await expect(editor(page)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Tab");
      await expect(editor(page)).toBeFocused();
    }
  });
});

test("at 1280x800 Run tests is whole when the step opens, with a text above and a draft of 12 lines", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await withVaultFiles(page, files, async () => {
    const isWhole = async () => {
      await expect(editor(page)).toBeVisible();
      await expect(runButton(page)).toBeInViewport({ ratio: 1 });
      const [bar, button] = [await page.locator("[data-bar]").boundingBox(), await runButton(page).boundingBox()];
      expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
      // Nothing lies over it.
      await runButton(page).click({ trial: true });
    };
    await page.goto("/lessons/sample-workspace?step=3");
    await isWhole();
    await editor(page).fill(Array.from({ length: 12 }, (_, line) => `line_${line} = ${line}`).join("\n"));
    await page.goto("/lessons/sample-workspace?step=3");
    await expect(editor(page)).toContainText("line_11");
    await isWhole();
    await goToStep(page, 1);
    await goToStep(page, 3);
    await isWhole();
  });
});

test("switching tabs keeps the code, the result and a run in progress", async ({ page }) => {
  test.slow();
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await run(page, wrong, "0 of 2 tests pass");
    const visitAll = async () => {
      for (const name of ["Theory", "Solution", "Attempts", "Description"]) await tab(page, name).click();
    };
    await visitAll();
    await expect(outcome(page)).toContainText("0 of 2 tests pass");
    await expect(editor(page)).toContainText("the learner's own wrong try");

    await editor(page).fill(`import time\ntime.sleep(3)\n${right}`);
    await runButton(page).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await visitAll();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(outcome(page)).toContainText("All 2 tests pass", { timeout: 15_000 });
    await expect(page.getByText("could not be saved")).toHaveCount(0);
  });
});

test("the arrow keys walk along the tabs without opening one or leaving the step, and Theory leads to its step", async ({ page }) => {
  const opened = () => databaseQuery("select exercise_id from opened_solution");
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await tab(page, "Description").focus();
    for (const name of ["Theory", "Solution", "Attempts", "Notes", "Description", "Theory", "Solution"]) {
      await page.keyboard.press("ArrowRight");
      await expect(tab(page, name)).toBeFocused();
    }
    await expect(tab(page, "Description")).toHaveAttribute("aria-selected", "true");
    await page.waitForLoadState("networkidle");
    expect(await opened()).toEqual([]);
    await page.keyboard.press("End");
    await expect(tab(page, "Notes")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect(tabPanel(page, "Solution")).toContainText("return items // size");
    await expect.poll(opened).toHaveLength(1);
    // Inside a panel they do nothing either.
    await page.keyboard.press("Tab");
    await expect(tabPanel(page, "Solution")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("Step 3 of")).toBeVisible();

    await tab(page, "Theory").click();
    const theory = tabPanel(page, "Theory");
    await expect(theory.locator("details")).toHaveCount(2);
    await expect(theory.getByText("The second idea.")).toBeHidden();
    await theory.getByText("What a queue of waiting letters").click();
    await expect(theory.getByText("The second idea.")).toBeVisible();
    await expect(theory.getByRole("region", { name: /^Board:/ })).toHaveCount(0);
    await theory.getByRole("button", { name: "Go to step 2" }).click();
    await expect(page.getByText("Step 2 of")).toBeVisible();
  });
});

test("in a visit from Review, attempts are saved and shown the same, and the place stays", async ({ page }) => {
  await withVaultFiles(page, files, async () => {
    await databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail) select id, 'sample-workspace', '{What the shop does next}' from learner");
    await databaseQuery("insert into opened_solution (learner_id, lesson_id, exercise_id, before_passing) select id, 'sample-workspace', 'sample-boxes', true from learner");
    await page.goto("/review");
    await page.getByRole("link", { name: "Open step 3" }).click();
    await run(page, right, "All 2 tests pass");
    await tab(page, "Attempts").click();
    await expect(attempts(page)).toHaveCount(1);
    await expect.poll(() => databaseQuery("select code from exercise_attempt")).toEqual([{ code: right }]);
    expect(await databaseQuery("select trail from lesson_progress")).toEqual([{ trail: ["What the shop does next"] }]);
  });
});

test("attempts that cannot be loaded are said, and can be tried again", async ({ page }) => {
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await page.waitForLoadState("networkidle");
    await page.route("**/lessons/**", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await tab(page, "Attempts").click();
    await expect(tabPanel(page, "Attempts")).toContainText("could not be loaded");
    await page.unroute("**/lessons/**");
    await tabPanel(page, "Attempts").getByRole("button", { name: "Try again" }).click();
    await expect(tabPanel(page, "Attempts")).toContainText("No attempts yet");
  });
});

test("at 1280x800 the editor and Run tests stay on screen together, with long code and open theory", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    await editor(page).fill("x = 1\n".repeat(80));
    await tab(page, "Theory").click();
    for (const fold of await tabPanel(page, "Theory").locator("summary").all()) await fold.click();
    const box = page.locator("div:has(> .cm-editor)");
    // With a text above, the editor's last lines wait below the button until the page is moved.
    for (const [top, shown] of [[0, 0.5], [10_000, 0.99]] as const) {
      await page.evaluate((to) => { window.scrollTo(0, to); }, top);
      await expect(box).toBeInViewport({ ratio: shown });
      await expect(runButton(page)).toBeInViewport({ ratio: 1 });
      const bar = await page.locator("[data-bar]").boundingBox();
      const button = await runButton(page).boundingBox();
      expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
    }
    // Beside each other, not below.
    const [tabs, code] = [await page.getByRole("tablist").boundingBox(), await box.boundingBox()];
    expect((tabs?.x ?? 0) + (tabs?.width ?? 0)).toBeLessThan(code?.x ?? 0);
    expect(await overflow(page)).toBe(0);
  });
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}x${height} no tab scrolls sideways, and each passes axe in both themes`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await withVaultFiles(page, files, async () => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openExercise(page);
      await run(page, `${wrong}# ${"a long line of words ".repeat(8)}\n`, "0 of 2 tests pass");
      for (const name of ["Description", "Theory", "Solution", "Attempts", "Notes"]) {
        await tab(page, name).click();
        if (name === "Attempts") await expect(attempts(page)).toHaveCount(1);
        for (const fold of await tabPanel(page, name).locator("summary").all()) await fold.click();
        expect(await overflow(page), name).toBe(0);
        const panel = tabPanel(page, name);
        expect(await panel.evaluate((element) => element.scrollWidth - element.clientWidth), name).toBe(0);
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme });
          // The colours change by transitions, one level of the page after the other.
          await expect.poll(() => page.evaluate(() => !document.getAnimations().some((moving) => moving instanceof CSSTransition))).toBe(true);
          expect((await new AxeBuilder({ page }).analyze()).violations, `${name} in ${colorScheme}`).toEqual([]);
          const folder = process.env["SHOTS"];
          if (folder) await page.screenshot({ path: `${folder}/${width}-${name}-${colorScheme}.png`, fullPage: width === 375, animations: "disabled" });
        }
      }
    });
  });
}

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

// As long as a real lesson, because short texts hide mistakes in the layout.
const sentence = "A shop packs its letters in the order in which they come in, and it writes each number down before it goes on. ";
const solution = `def fits_with(box, letter):
    # Two letters fit when they are the same.
    return len(box) > 0 and box[-1] == letter


def pack(letters):
    result = []
    box = []
    for letter in letters:
        if fits_with(box, letter):
            box.append(letter)
        else:
            if box:
                result.append("".join(box))
            box = [letter]
    if box:
        result.append("".join(box))
    return result
`;
const indent = (text: string) => text.replace(/^(?=.)/gm, "  ");
const files = {
  "Lessons/sample-steps/lesson.md": `---
id: sample-steps
title: How does a shop pack letters that belong together into the same box?
summary: S
timeBox: 10
difficulty: 1
outcome: O
sources: []
---

## Why a shop that packs its letters looks at the last one before it goes on

The first idea. ${sentence.repeat(3)}

## Write the function that packs equal letters that stand next to each other

Now it is your turn. ${sentence.repeat(3)}

\`\`\`los:exercise
id: sample-pack
title: Pack equal letters that stand next to each other
prompt: |
  ${sentence.repeat(2)}
starter: |
  def pack(letters):
      return []
tests:
  - { name: "keeps different letters apart", code: "assert pack('ab') == ['a', 'b']" }
  - { name: "packs nothing when there is nothing", code: "assert pack('') == []" }
solution: |
${indent(solution)}
trace: pack("too")
\`\`\`

## What the shop does next

The last idea. ${sentence.repeat(3)}
`,
};

const dialog = (page: Page) => page.getByRole("dialog");
const said = (page: Page) => dialog(page).getByRole("status");
const count = (page: Page) => dialog(page).getByRole("slider");
const button = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const holds = (page: Page) => dialog(page).getByRole("region", { name: "What Python holds now" });

async function openExercise(page: Page) {
  await page.goto("/lessons/sample-steps");
  await goToStep(page, 2);
  await expect(page.getByRole("textbox", { name: "Your code" })).toBeVisible();
}
async function openSolution(page: Page) {
  await page.getByRole("tab", { name: "Solution" }).click();
  await page.getByRole("button", { name: "Step through the solution" }).click();
  await expect(said(page)).toContainText("pack starts with letters = 'too'.", { timeout: 30_000 });
}
async function stepThrough(page: Page, code: string) {
  await page.getByRole("textbox", { name: "Your code" }).fill(code);
  await page.getByRole("button", { name: "Step through", exact: true }).click();
}

test("the solution is walked with the keys, the buttons and the slider, both ways", async ({ page }) => {
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    const before = page.url();
    await openSolution(page);
    await expect(button(page, "Next")).toBeFocused();
    // Deep lines stand as far in as they are written: line 14 four characters further than line 13.
    const starts = await dialog(page).locator("pre > span > span:last-child").evaluateAll((lines) => lines.map((line) => parseFloat(getComputedStyle(line).paddingLeft)));
    const [first = 0, second = 0, inner = 0, deep = 0] = [starts[0], starts[1], starts[12], starts[13]];
    expect(deep - inner).toBeCloseTo(second - first, 1);
    await page.keyboard.press("ArrowRight");
    await expect(said(page)).toContainText("result is now [].");
    await expect(dialog(page).locator("[aria-current]")).toContainText("result = []");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(said(page)).toContainText("letter is now 't'.");
    await page.keyboard.press("ArrowRight");
    await expect(said(page)).toContainText("fits_with starts with box = [] and letter = 't'.");
    await expect(holds(page)).toContainText("fits_with([], 't')");
    await expect(holds(page)).toContainText("waits in line 10");

    await page.keyboard.press("End");
    await expect(said(page)).toContainText("pack gives back ['t', 'oo'].");
    await expect(button(page, "Next")).toHaveAttribute("aria-disabled", "true");
    await button(page, "Back").click();
    await expect(said(page)).toContainText("result is now ['t', 'oo'].");
    await expect(holds(page)).toContainText("was ['t']");
    await count(page).focus();
    await page.keyboard.press("Home");
    await expect(said(page)).toContainText("pack starts");
    await page.keyboard.press("ArrowRight");
    await expect(said(page)).toContainText("result is now [].");
    await button(page, "Last step").click();
    await expect(said(page)).toContainText("the last step");
    await button(page, "First step").click();
    await expect(said(page)).toContainText("pack starts");

    await dialog(page).getByRole("combobox", { name: "Run" }).selectOption("pack('ab')");
    await expect(said(page)).toContainText("pack starts with letters = 'ab'.", { timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Step through the solution" })).toBeFocused();
    expect(page.url()).toBe(before);
    await expect(page.getByRole("textbox", { name: "Your code" })).toBeVisible();
  });
});

test("own code that never ends is cut or stopped, and the tests run afterwards", async ({ page }) => {
  test.slow();
  await withVaultFiles(page, files, async () => {
    await openExercise(page);
    // It catches even the error that ends the recording.
    await stepThrough(page, "def pack(letters):\n    n = 0\n    while True:\n        try:\n            n += 1\n        except BaseException:\n            pass\n");
    await expect(dialog(page)).toContainText("These are its first 1000 steps.", { timeout: 30_000 });
    await expect(count(page)).toHaveAttribute("max", "1000");
    await button(page, "Close").click();

    await stepThrough(page, "def pack(letters):\n    n = 1\n    return sum(iter(int, 1))\n");
    await button(page, "Stop").click();
    await expect(dialog(page)).toContainText("You stopped the run.");
    await expect(count(page)).toHaveAttribute("max", "2");
    await page.keyboard.press("End");
    await expect(said(page)).toContainText("n is now 1.");

    // Closed while it runs, it does not hold up what comes next.
    await dialog(page).getByRole("combobox", { name: "Run" }).selectOption("pack('')");
    await expect(button(page, "Stop")).toBeVisible({ timeout: 30_000 });
    await button(page, "Close").click();
    await page.getByRole("textbox", { name: "Your code" }).fill(solution);
    await expect(page.getByRole("button", { name: "Run tests" })).not.toHaveAttribute("aria-disabled", "true");
    await page.getByRole("button", { name: "Run tests" }).click();
    await expect(page.getByRole("region", { name: /^Exercise:/ }).getByRole("status")).toContainText("All 2 tests pass", { timeout: 30_000 });

    await stepThrough(page, "def pack(letters):\n    return pack(letters)\n");
    await expect(dialog(page)).toContainText("Step 1 of", { timeout: 30_000 });
    await page.keyboard.press("End");
    for (let step = 0; step < 4; step++) await page.keyboard.press("ArrowLeft");
    await expect(said(page)).toContainText("never stops (RecursionError).");
    await expect(said(page)).toContainText("steps before this are left out");
    await button(page, "Close").click();

    await page.setViewportSize({ width: 375, height: 812 });
    await stepThrough(page, "def pack(letters):\n    return input('?')\n");
    await expect(dialog(page)).toContainText("Step 1 of", { timeout: 30_000 });
    await page.keyboard.press("End");
    await expect(holds(page).getByText("Put the value in your code instead.")).toBeInViewport({ ratio: 1 });
    if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/375-message.png` });
    await button(page, "Close").click();

    await stepThrough(page, "def pack(letters:\n    pass\n");
    await expect(said(page)).toContainText("SyntaxError", { timeout: 30_000 });
  });
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  test(`at ${width}x${height} the line, what changed and the controls are seen together, and pass axe in both themes`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await withVaultFiles(page, files, async () => {
      await openExercise(page);
      await openSolution(page);
      const steps = Number(await count(page).getAttribute("max"));
      for (let step = 1; step <= steps; step++) {
        // One look at the page for all parts, because there are many steps.
        expect(await page.evaluate(() => {
          const isWhole = (selector: string) => {
            const part = document.querySelector(`dialog ${selector}`);
            if (!part) return false;
            const { top, bottom, left, right } = part.getBoundingClientRect();
            const box = (part.closest("[role=region]") ?? document.documentElement).getBoundingClientRect();
            return top >= Math.max(0, box.top) - 1 && bottom <= Math.min(innerHeight, box.bottom) + 1 && left >= 0 && right <= innerWidth;
          };
          return ["[aria-current]", "[role=status]", "[role=region] li", "[type=range]", "footer [role=group]"].filter((part) => !isWhole(part));
        }), `out of sight at step ${step}`).toEqual([]);
        if (step < steps) await page.keyboard.press("ArrowRight");
      }
      expect(await dialog(page).evaluate((element) => [element.scrollWidth - element.clientWidth, element.scrollHeight - element.clientHeight])).toEqual([0, 0]);
      await button(page, "Back").click();
      const folder = process.env["SHOTS"];
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        // The colours of buttons change over a moment.
        await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
        expect((await new AxeBuilder({ page }).analyze()).violations, colorScheme).toEqual([]);
        if (folder) await page.screenshot({ path: `${folder}/${width}-${colorScheme}.png`, animations: "disabled" });
      }
      if (folder) {
        await count(page).fill("5");
        await page.screenshot({ path: `${folder}/${width}-call.png` });
        await button(page, "Close").click();
        await page.screenshot({ path: `${folder}/${width}-closed.png` });
      }
    });
  });
}

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { answeredWeeksAgo, answerFixtureQuestions, databaseQuery, expect, learnerTest, manyQuestions, studiedForAYear, test, withVaultFiles, yearOfLessons } from "./support/test";

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

learnerTest("the theme follows the device until chosen, then is remembered", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const dark = await background(page);
  await page.emulateMedia({ colorScheme: "light" });
  const light = await background(page);
  expect(light).not.toBe(dark);

  await page.getByRole("radio", { name: "Dark theme" }).check();
  expect(await background(page)).toBe(dark);

  // The server already sends the choice, so the first paint is right.
  const response = await page.reload();
  expect(await response?.text()).toMatch(/<html[^>]*data-theme="dark"/);
  expect(await background(page)).toBe(dark);
  await expect(page.getByRole("radio", { name: "Dark theme" })).toBeChecked();

  await page.getByRole("radio", { name: "Same as device" }).check();
  expect(await background(page)).toBe(light);
});

/** Things to press that are under 44px either way, or stick out of a 375px screen. */
function tooSmallOrOutside(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a, button, input:not([type=hidden]), select, textarea, summary, [role=button]")].flatMap(
      (element) => {
        // In a closed sheet, a folded layer, or a part for wide screens only.
        if (!element.checkVisibility()) return [];
        // A press on its label counts as well.
        const { width, height, left, right } = (element.closest("label") ?? element).getBoundingClientRect();
        const isFine = width >= 44 && height >= 44 && left >= 0 && right <= 375;
        return isFine ? [] : [`${element.outerHTML.slice(0, 80)}: ${width}x${height}, ${left} to ${right}`];
      },
    ),
  );
}

async function expectScreensToFit(page: Page, paths: string[]) {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of paths) {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      // An address that differs only after the # would not load anew, and its colours would still be fading.
      if (path.includes("#")) await page.goto("about:blank");
      await page.goto(path);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `${path} scrolls sideways`).toBeLessThanOrEqual(375);
      expect(await tooSmallOrOutside(page), path).toEqual([]);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations, `${path} in ${colorScheme}`).toEqual([]);
    }
  }
}

learnerTest("the learner's screens fit 375px and pass axe in both themes", async ({ page }) => {
  const screens = ["/", "/roadmap", "/roadmap?show=the-long-path", "/lessons/how-queues-work"];
  await expectScreensToFit(page, screens);
  await page.goto("/");
  await page.getByRole("button", { name: /minutes/ }).first().click();
  await expect(page.getByRole("link", { name: "Resume" })).toBeVisible();
  await expectScreensToFit(page, ["/", "/roadmap"]);

  await page.getByRole("button", { name: /^You are here/ }).click();
  await page.getByText("See the steps").last().click();
  expect(await tooSmallOrOutside(page)).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

learnerTest("Review and Today with something to review fit 375px and pass axe in both themes", async ({ page }) => {
  await expectScreensToFit(page, ["/review"]);
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, done_at) select id, 'how-queues-work', '{a}', now() from learner",
  );
  await databaseQuery("insert into skipped_exercise (learner_id, lesson_id, exercise_id) select id, 'how-queues-work', 'take-next' from learner");
  await answerFixtureQuestions();
  await page.goto("/");
  await expect(page.getByText("2 questions, about 3 minutes")).toBeVisible();
  await expectScreensToFit(page, ["/", "/review", "/notes", "/notes#q=queue", "/notes/how-queues-work"]);
});

learnerTest("Today and Review after weeks away fit 375px and pass axe in both themes", async ({ page }) => {
  await withVaultFiles(page, manyQuestions, async () => {
    await answeredWeeksAgo();
    await page.goto("/");
    await expect(page.getByText("10 questions, about 10 minutes")).toBeVisible();
    await expectScreensToFit(page, ["/", "/review"]);
  });
});

learnerTest("Stats with nothing, one lesson and a year fits 375px and passes axe in both themes", async ({ page }) => {
  await expectScreensToFit(page, ["/stats"]);
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, done_at) select id, 'how-queues-work', '{a}', now() from learner",
  );
  await answerFixtureQuestions();
  await expectScreensToFit(page, ["/stats"]);
  await withVaultFiles(page, yearOfLessons, async () => {
    await studiedForAYear();
    await expectScreensToFit(page, ["/stats"]);
  });
});

learnerTest("the main menu fits 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/stats"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const tops = await page.getByRole("navigation", { name: "Main" }).getByRole("link").evaluateAll((links) => links.map((link) => link.getBoundingClientRect().top));
    expect(tops).toHaveLength(4);
    expect(new Set(tops).size).toBe(1);
  }
});

learnerTest("the roadmap with its panel passes axe on a wide screen", async ({ page }) => {
  await page.goto("/roadmap");
  await expect(page.getByRole("complementary")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("public screens fit 375px and pass axe in both themes", async ({ page }) => {
  await expectScreensToFit(page, ["/login", "/login/refused?error=not_the_learner", "/nowhere"]);
});

learnerTest("everything is reachable by keyboard, with a visible focus ring", async ({ page }) => {
  await page.goto("/");
  const stops: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const ring = [element, element.parentElement].some(
        (candidate) => candidate && getComputedStyle(candidate).outlineStyle === "solid",
      );
      const label = element instanceof HTMLInputElement ? element.labels?.[0] : element;
      return `${label?.textContent ?? ""}${ring ? "" : " (no ring)"}`;
    });
    stops.push(stop);
  }
  expect(stops).toEqual([
    "Skip to content",
    "Learning OS",
    "Today",
    "Roadmap",
    "Notes",
    "Stats",
    "Same as device",
    "Log out",
    "10minutes",
    "25minutes",
    "50minutes",
    "90minutes",
  ]);

  await page.reload();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "10 minutes" })).toBeFocused();
});

learnerTest("reduced motion switches transitions off", async ({ page }) => {
  const duration = () =>
    page
      .getByRole("link", { name: "Roadmap", exact: true })
      .evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration));
  await page.goto("/");
  expect(await duration()).toBeGreaterThan(0.05);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await duration()).toBeLessThan(0.001);
});

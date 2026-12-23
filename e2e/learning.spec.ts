import type { Page } from "@playwright/test";
import { databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const start = (page: Page) => page.getByRole("link", { name: "Start", exact: true });
const resume = (page: Page) => page.getByRole("link", { name: "Resume", exact: true });
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
/** The node's own row on the path, whichever way it is described. */
const node = (page: Page, name: string | RegExp) => page.getByRole("listitem").getByRole("button", { name });

test("choose time, start, come back, resume at the same step", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page)).toHaveText("How much time do you have?");
  await page.getByRole("button", { name: "25 minutes" }).click();
  await expect(heading(page)).toHaveText("How does a queue work?");
  await expect(page.getByText("It is next on your roadmap. You have 25 minutes, and the whole lesson takes about 10.")).toBeVisible();
  const saved = () => page.waitForResponse((response) => response.request().method() === "POST");
  const opened = saved();
  await start(page).click();

  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  expect((await opened).headers()["x-action-revalidated"]).toBeDefined();
  for (const step of [2, 3]) {
    const answer = saved();
    await goToStep(page, step);
    // Saving a step does not render the screens again.
    expect((await answer).headers()["x-action-revalidated"]).toBeUndefined();
  }

  // With the browser's own button, which would show an old copy if there was one.
  await page.goBack();
  await expect(page.getByText("6 minutes, steps 3 to 5 of 5")).toBeVisible();
  await page.reload();
  await resume(page).click();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
  await expect(page.getByText("The same idea in Persian")).toBeVisible();
});

test("leaving a lesson and going back to it opens the step that was left", async ({ page }) => {
  await page.goto("/lessons/how-queues-work");
  await goToStep(page, 2);
  await goToStep(page, 3);
  // At once, before the last step can have been saved.
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(node(page, "You are here Queues Started, 6 min left")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
});

/** The practice path's lesson is done, so Today offers this one: 20 minutes a step. */
const longLesson = {
  "Lessons/sample-long/lesson.md":
    "---\nid: sample-long\ntitle: A long sample\nsummary: S\ntimeBox: 60\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\nText.\n\n## Two\n\nText.\n\n## Three\n\nText.\n",
  "Roadmaps/sample-long-path.yaml": JSON.stringify({
    id: "sample-long-path",
    title: "Sample long path",
    layers: [
      {
        id: "one",
        title: "One",
        nodes: [{ id: "long", title: "Long", lesson: "sample-long", depth: "job-ready", minutes: 60, difficulty: 1 }],
      },
    ],
  }),
};

test("each part session goes on where the last one ended", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, done_at) select id, 'how-queues-work', '{a}', now() from learner",
  );
  const next = page.getByRole("button", { name: "Next" });
  const isOver = page.getByText("This session ends here.");
  await withVaultFiles(page, longLesson, async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await expect(page.getByText("20 minutes, step 1 of 3")).toBeVisible();
    await start(page).click();
    await expect(page.getByText("Step 1 of 3")).toBeVisible();
    await expect(isOver).toHaveCount(0);
    await next.click();
    await expect(isOver).toBeVisible();
    await page.getByRole("link", { name: "Go to Today" }).click();

    await expect(page.getByText("20 minutes, step 2 of 3")).toBeVisible();
    await resume(page).click();
    await expect(page.getByText("Step 2 of 3")).toBeVisible();
    await expect(isOver).toHaveCount(0);
    await next.click();
    await expect(page.getByText("Next time you start at step 3 of 3.")).toBeVisible();
    await page.getByRole("link", { name: "Go to Today" }).click();

    // The last step was saved as the place, but it still has to be read.
    await expect(page.getByText("20 minutes, step 3 of 3")).toBeVisible();
    await resume(page).click();
    await expect(page.getByText("Step 3 of 3")).toBeVisible();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await expect(heading(page)).toHaveText("You are up to date");
  });
});

test("at the end of a part session the learner can keep going", async ({ page }) => {
  await page.goto("/lessons/how-queues-work?until=2");
  const next = page.getByRole("button", { name: "Next" });
  await goToStep(page, 2);
  await next.click();
  await expect(page.getByText("This session ends here.")).toBeVisible();
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
  // It does not end a second time.
  await page.getByRole("button", { name: "Previous" }).click();
  await next.click();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
});

test("when only exercises and questions are left, Today says so and opens the first", async ({ page }) => {
  await page.goto("/lessons/how-queues-work");
  await goToStep(page, 5);
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await page.getByRole("button", { name: "10 minutes" }).click();
  await expect(page.getByText("Only 1 exercise and 3 questions are left to do.")).toBeVisible();
  await expect(page.getByText("4 minutes, steps 4 to 5 of 5")).toBeVisible();
  await resume(page).click();
  await expect(page.getByText("Write it yourself")).toBeVisible();

  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await expect(page.getByText("Only 3 questions are left to do.")).toBeVisible();
  await expect(page.getByText("2 minutes, step 5 of 5")).toBeVisible();
  await resume(page).click();
  await expect(page.getByText("Check yourself")).toBeVisible();
});

test("a lesson longer than the chosen time says that it is split, and a done lesson stays at hand", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, done_at) select id, 'how-queues-work', '{a}', now() from learner",
  );
  const file = "Lessons/sample-long/lesson.md";
  const files = { ...longLesson, [file]: longLesson[file].replace("timeBox: 60", "timeBox: 25") };
  await withVaultFiles(page, files, async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "10 minutes" }).click();
    await expect(page.getByText("You have 10 minutes, so this 25-minute lesson is split, and this part takes about 9.")).toBeVisible();
    await expect(start(page)).toBeVisible();
    await page.getByRole("link", { name: "Review lesson How does a queue work?" }).click();
    await expect(page.getByText("Step 1 of 5")).toBeVisible();
  });
});

test("the time choice is remembered, and changing it keeps the place", async ({ page }) => {
  await page.goto("/lessons/how-queues-work");
  await goToStep(page, 2);
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await page.getByRole("button", { name: "50 minutes" }).click();
  await expect(resume(page)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("You have 50 minutes today.")).toBeVisible();

  await page.getByText("Change time").click();
  await page.getByRole("button", { name: "10 min" }).click();
  await expect(page.getByText("You have 10 minutes today.")).toBeVisible();
  await expect(page.getByRole("button", { name: "10 min" })).toBeHidden();
  await expect(page.getByText("steps 2 to 5 of 5")).toBeVisible();

  // The next day asks again.
  await databaseQuery("update learner_choice set minutes_day = minutes_day - 1");
  await page.goto("/");
  await expect(heading(page)).toHaveText("How much time do you have?");
});

test.describe("far from UTC", () => {
  // Always another date than in New York.
  test.use({ timezoneId: "Pacific/Kiritimati" });

  test("the day is the one where the learner is", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "25 minutes" }).click();
    await expect(start(page)).toBeVisible();
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Pacific/Kiritimati" });
    expect(await databaseQuery("select minutes_day::text as day from learner_choice")).toEqual([{ day: today }]);
  });
});

test("a finished node counts in both roadmaps, and says so in words", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, done_at) select id, 'how-queues-work', '{a}', now() from learner",
  );
  await page.goto("/roadmap");
  await expect(page.getByText("1 of 2 lessons done", { exact: true }).first()).toBeVisible();
  await expect(node(page, "Queues Done")).toBeVisible();
  await expect(node(page, "Coming next Stacks Not written yet")).toBeVisible();
  await expect(page.locator("[aria-current=step]")).toHaveCount(0);
  await page.getByRole("link", { name: "The long path" }).click();
  await expect(page.getByText("1 of 45 lessons done", { exact: true })).toBeVisible();
  await expect(node(page, "Queues Done")).toBeVisible();

  await page.goto("/");
  await expect(heading(page)).toHaveText("You are up to date");
});

test("Deep shows every node, and the choice stays", async ({ page }) => {
  await page.goto("/roadmap?show=the-long-path");
  await expect(page.getByText("0 of 45 lessons done", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Deep" }).click();
  await expect(page.getByText("0 of 127 lessons done", { exact: true })).toBeVisible();
  await page.goto("/roadmap?show=the-long-path");
  await expect(page.getByRole("button", { name: "Deep" })).toHaveAttribute("aria-pressed", "true");
  // Six layers, of which only the one the learner is in is open.
  const layers = page.locator("main ol[role=list] > li:has(> details)");
  await expect(layers).toHaveCount(6);
  await expect(page.locator("main ol > li > details[open]")).toHaveCount(1);
  await expect(page.locator("main ol ol[role=list] > li > button")).toHaveCount(127);
});

test("the panel follows the keyboard, and Escape goes back to the path", async ({ page }) => {
  await page.goto("/roadmap");
  const panel = page.getByRole("complementary");
  await expect(panel.getByRole("heading", { name: "Queues" })).toBeVisible();
  await expect(panel.getByText("40%")).toBeVisible();
  await expect(panel.getByText("job postings")).toBeVisible();
  await expect(panel.getByText("5 steps, 1 scene, 1 board, 1 exercise and 3 questions")).toBeVisible();
  await expect(start(page)).toHaveAttribute("href", "/lessons/how-queues-work");

  await node(page, /^Stacks/).focus();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "Stacks" })).toBeFocused();
  await expect(panel.getByText("not written yet")).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(node(page, /^Stacks/)).toBeFocused();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test("a node opens a sheet from the bottom", async ({ page }) => {
    await page.goto("/roadmap");
    await expect(start(page)).toBeInViewport();
    await node(page, /Queues/).tap();
    const sheet = page.getByRole("dialog", { name: "Queues" });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(812);
    await sheet.getByRole("button", { name: "Close" }).tap();
    await expect(sheet).toBeHidden();
    await expect(node(page, /Queues/)).toBeFocused();
  });

  test("labels never touch, however long the titles are", async ({ page }) => {
    await databaseQuery("insert into learner_choice (learner_id, depth) select id, 'deep' from learner");
    await page.goto("/roadmap?show=the-long-path");
    const [, ...folded] = await page.locator("main ol > li > details > summary").all();
    for (const layer of folded) await layer.click();
    const labels = await page.locator("[data-label]").evaluateAll((elements) =>
      elements.map((element) => {
        const { top, bottom, left, right } = element.getBoundingClientRect();
        const lines = Math.round((element.children[0]?.getBoundingClientRect().height ?? 0) / 23);
        return { text: element.textContent, top, bottom, left, right, lines };
      }),
    );
    expect(labels).toHaveLength(127);
    // Otherwise this proves nothing.
    expect(labels.filter(({ lines }) => lines >= 3).length).toBeGreaterThan(20);
    const touching = labels.flatMap((label, index) => {
      const next = labels[index + 1];
      return next && next.top < label.bottom ? [`${label.text} / ${next.text}`] : [];
    });
    expect(touching).toEqual([]);
    expect(labels.filter(({ left, right }) => left < 0 || right > 375)).toEqual([]);
  });

  /** A node that waits for another one, and one whose lesson is missing. */
  const sheetPath = {
    "Lessons/sample-stacks/lesson.md":
      "---\nid: sample-stacks\ntitle: Sample\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\nText.\n",
    "Roadmaps/sheet-path.yaml": JSON.stringify({
      id: "sheet-path",
      title: "Sheet path",
      layers: [
        {
          id: "one",
          title: "One",
          nodes: [
            { id: "first", title: "First", lesson: "how-queues-work" },
            { id: "waits", title: "Waits", lesson: "sample-stacks", requires: ["first"] },
            { id: "broken", title: "Broken", lesson: "not-there" },
          ].map((node) => ({ depth: "job-ready", minutes: 10, difficulty: 1, ...node })),
        },
      ],
    }),
  };

  test("the sheet closes before its link goes to what to fix", async ({ page }) => {
    await withVaultFiles(page, sheetPath, async () => {
      await page.goto("/roadmap?show=sheet-path");
      await node(page, /^Broken/).tap();
      const sheet = page.getByRole("dialog", { name: "Broken" });
      await sheet.getByRole("link", { name: "See what to fix" }).tap();
      await expect(sheet).toBeHidden();
      await expect(page.locator("#vault")).toBeInViewport();
      await expect(page.locator("#vault")).toBeFocused();
    });
  });

  test("the sheet keeps the focus, and gives it back to the node it shows", async ({ page }) => {
    await withVaultFiles(page, sheetPath, async () => {
      await page.goto("/roadmap?show=sheet-path");
      await node(page, /^Waits/).press("Enter");
      await page.getByRole("dialog", { name: "Waits" }).getByRole("button", { name: "Go to First first" }).press("Enter");
      const sheet = page.getByRole("dialog", { name: "First" });
      await expect(sheet.getByRole("heading", { name: "First" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(node(page, /First Next/)).toBeFocused();
    });
  });

  test("127 nodes answer quickly on a slow phone", async ({ page }) => {
    await databaseQuery("insert into learner_choice (learner_id, depth) select id, 'deep' from learner");
    const browser = await page.context().newCDPSession(page);
    await browser.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("/roadmap?show=the-long-path");
    // The first layer is open already.
    const [, ...folded] = await page.locator("main ol > li > details > summary").all();
    for (const layer of folded) await layer.click();
    await page.getByText("Sample topic number 124").scrollIntoViewIfNeeded();
    const opened = await page.evaluate(async () => {
      const started = performance.now();
      document.getElementById("node-topic-124")?.click();
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      return performance.now() - started;
    });
    await expect(page.getByRole("dialog", { name: "Sample topic number 124" })).toBeVisible();
    // Generous, as CI machines vary a lot. Locally it is about a tenth of this.
    expect(opened).toBeLessThan(1000);
  });
});

test("a lesson that does not exist is not found", async ({ page }) => {
  expect((await page.goto("/lessons/nope"))?.status()).toBe(404);
});

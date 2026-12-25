import type { Page, Request } from "@playwright/test";
import { databaseQuery, expect, goToStep, holdAction, learnerTest as test, withVaultFiles } from "./support/test";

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
  await expect(node(page, "You are here How does a queue work? Queues · Started, 6 min left")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
});

const savedPlace = () => databaseQuery("select cardinality(trail) as step from lesson_progress");

for (const [late, isLate] of [
  ["the reply that drops the old copy", (request: Request) => new URL(request.url()).pathname === "/roadmap"],
  ["the save of the last step", (request: Request) => (request.postData() ?? "").includes('"index":2')],
] as const) {
  test(`going back to a lesson before ${late} has arrived opens the step that was left, and keeps the place`, async ({ page }) => {
    const { isHeld, letThrough } = await holdAction(page, isLate);
    await page.goto("/lessons/how-queues-work");
    await goToStep(page, 2);
    await goToStep(page, 3);
    await page.getByRole("link", { name: "Roadmap", exact: true }).click();
    await expect(page).toHaveURL("/roadmap");
    await isHeld();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "How does a queue work?" })).toBeVisible();
    await expect(page.getByText("Step 1 of 5")).toHaveCount(0);
    letThrough();
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await savedPlace()).toEqual([{ step: 3 }]);
    await expect(page.getByText("Step 3 of 5")).toBeVisible();
  });
}

/** What `showFresh` sends: it has nothing to say. */
const isAskedAnew = (request: Request) => request.method() === "POST" && request.postData() === "[]";
const lessonLeftAtStep3 = async (page: Page) => {
  await page.goto("/lessons/how-queues-work");
  await goToStep(page, 2);
  await goToStep(page, 3);
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(page).toHaveURL("/roadmap");
};
/** Longer than the lesson waits for a newer copy. */
const afterTheWait = { timeout: 8000 };

for (const [what, isLate, most] of [
  ["the save of the last step", (request: Request) => (request.postData() ?? "").includes('"index":2'), 1],
  ["the reply with the new copy", isAskedAnew, Infinity],
] as const) {
  test(`${what} never comes: the lesson opens where it was left, and stays as it is when it comes after all`, async ({ page }) => {
    const { isHeld, letThrough } = await holdAction(page, isLate, most);
    await lessonLeftAtStep3(page);
    await isHeld();
    await page.goBack();
    await expect(page.getByText("Opening the step you left…")).toBeVisible();
    await expect(page.getByText("Step 3 of 5")).toBeVisible(afterTheWait);
    await goToStep(page, 4);
    if (most === 1) await expect.poll(savedPlace).toEqual([{ step: 4 }]);
    await page.evaluate(() => { window.scrollTo({ top: 60, behavior: "instant" }); });
    const place = await page.evaluate(() => window.scrollY);
    letThrough();
    await page.waitForLoadState("networkidle");
    // Longer than the saves that follow take.
    await page.waitForTimeout(1000);
    await expect(page.getByText("Step 4 of 5")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(place);
    expect(await savedPlace()).toEqual([{ step: 4 }]);
  });
}

test("a reply without a new copy opens the lesson where it was left", async ({ page }) => {
  await page.route("**/*", (route) => (isAskedAnew(route.request()) ? route.fulfill({ contentType: "text/x-component", body: '0:{"a":"$@1"}\n1:"$undefined"\n' }) : route.fallback()));
  await lessonLeftAtStep3(page);
  await page.goBack();
  await expect(page.getByText("Opening the step you left…")).toBeVisible();
  await expect(page.getByText("Step 3 of 5")).toBeVisible(afterTheWait);
  await page.waitForLoadState("networkidle");
  expect(await savedPlace()).toEqual([{ step: 3 }]);
});

test("going back to a lesson without a connection opens the step that was left", async ({ page, context }) => {
  await page.goto("/lessons/how-queues-work");
  await goToStep(page, 2);
  await goToStep(page, 3);
  await page.waitForLoadState("networkidle");
  await page.route("**/roadmap", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  const lost = page.waitForEvent("requestfailed", (request) => request.method() === "POST");
  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(heading(page)).toHaveText("Practice path");
  await lost;
  await context.setOffline(true);
  await page.goBack();
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
  await goToStep(page, 4);
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(savedPlace).toEqual([{ step: 4 }]);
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
  await expect(node(page, "How does a queue work? Queues · Done")).toBeVisible();
  await expect(node(page, "Coming next Stacks Not written yet")).toBeVisible();
  await expect(page.locator("[aria-current=step]")).toHaveCount(0);
  await page.getByRole("link", { name: "The long path" }).click();
  await expect(page.getByText("1 of 45 lessons done", { exact: true })).toBeVisible();
  await expect(node(page, "How does a queue work? Queues · Done")).toBeVisible();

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

test("the roadmap calls a node with a lesson what the lesson page calls it", async ({ page }) => {
  await page.goto("/roadmap");
  const panel = page.getByRole("complementary");
  const title = await panel.getByRole("heading").textContent();
  await expect(panel.getByText("Topic: Queues")).toBeVisible();
  // What it needs first has the same name everywhere.
  await node(page, /^Stacks/).click();
  await expect(panel.getByRole("definition").filter({ hasText: title ?? "" })).toBeVisible();
  await node(page, /Queues/).click();
  await start(page).click();
  await expect(heading(page)).toHaveText(title ?? "");
});

test("another depth keeps the open layers, the chosen node and its open steps", async ({ page }) => {
  await page.goto("/roadmap?show=the-long-path");
  const layer = (index: number) => page.locator("main ol > li > details").nth(index);
  const panel = page.getByRole("complementary");
  await panel.getByText("See the steps").click();
  await expect(panel.locator("details")).toHaveAttribute("open");
  await layer(2).locator("summary").click();
  for (const [name, total] of [["Deep", 127], ["Job-ready", 45]] as const) {
    await page.getByRole("button", { name }).click();
    await expect(page.getByText(`0 of ${total} lessons done`, { exact: true })).toBeVisible();
    await expect(panel.locator("details")).toHaveAttribute("open");
    await expect(layer(0)).toHaveAttribute("open");
    await expect(layer(1)).not.toHaveAttribute("open");
    await expect(layer(2)).toHaveAttribute("open");
  }

  await layer(0).locator("summary").click();
  await page.locator("#node-topic-2").click();
  await page.getByRole("button", { name: "Deep" }).click();
  await expect(page.getByText("0 of 127 lessons done", { exact: true })).toBeVisible();
  await expect(panel.getByRole("heading", { name: /^Sample topic number 2 / })).toBeVisible();
  // A layer the learner folded stays folded too.
  await expect(layer(0)).not.toHaveAttribute("open");

  // This one is only in Deep, so Job-ready shows where the learner is.
  await page.locator("#node-topic-50").click();
  await page.getByRole("button", { name: "Job-ready" }).click();
  await expect(panel.getByRole("heading", { name: "How does a queue work?" })).toBeVisible();
});

test("a layer that only Deep has is still open when Deep comes back", async ({ page }) => {
  await databaseQuery("insert into learner_choice (learner_id, depth) select id, 'deep' from learner");
  await page.goto("/roadmap");
  const further = page.locator("details", { has: page.getByRole("heading", { name: "Further" }) });
  await further.locator("summary").click();
  await expect(further).toHaveAttribute("open");
  await page.getByRole("button", { name: "Job-ready" }).click();
  await expect(further).toHaveCount(0);
  await page.getByRole("button", { name: "Deep" }).click();
  await expect(further).toHaveAttribute("open");
});

const tinyLesson = (id: string, title: string) => ({
  [`Lessons/${id}/lesson.md`]: `---\nid: ${id}\ntitle: ${title}\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\nText.\n`,
});
const samplePath = (id: string, title: string, layers: { id: string; nodes: object[] }[]) => ({
  [`Roadmaps/${id}.yaml`]: JSON.stringify({
    id,
    title,
    layers: layers.map((layer) => ({
      id: layer.id.toLowerCase(),
      title: layer.id,
      nodes: layer.nodes.map((node) => ({ depth: "job-ready", minutes: 10, difficulty: 1, ...node })),
    })),
  }),
});

/** Where the learner is differs: in Deep it is Early, in Job-ready it is Late. */
const movingPath = {
  ...tinyLesson("sample-early", "An early sample"),
  ...tinyLesson("sample-late", "A late sample"),
  ...samplePath("moving-path", "Moving path", [
    { id: "Early", nodes: [{ id: "early", title: "E", lesson: "sample-early", depth: "deep" }, { id: "unwritten", title: "U" }] },
    { id: "Late", nodes: [{ id: "late", title: "L", lesson: "sample-late" }] },
  ]),
};

for (const way of ["a direct load", "a link"] as const) {
  test(`the layer where the learner is stays open while it moves between depths, after ${way}`, async ({ page }) => {
    await withVaultFiles(page, movingPath, async () => {
      if (way === "a link") {
        await page.goto("/roadmap");
        await page.getByRole("link", { name: "Moving path" }).click();
      } else await page.goto("/roadmap?show=moving-path");
      const open = page.locator("main ol > li > details[open]").getByRole("heading");
      const pick = async (depth: string, total: number) => {
        await page.getByRole("button", { name: depth }).click();
        await expect(page.getByText(`0 of ${total} lessons done`, { exact: true }).first()).toBeVisible();
        // The browser tells of an opened layer a moment later.
        await page.waitForTimeout(200);
      };
      await expect(open).toHaveText(["Late"]);
      await page.waitForTimeout(200);
      await pick("Deep", 3);
      await expect(open).toHaveText(["Early"]);
      await pick("Job-ready", 2);
      await expect(open).toHaveText(["Late"]);

      // What the learner does with the keyboard counts, and so does going back to a node in a folded layer.
      const late = page.locator("details", { has: page.getByRole("heading", { name: "Late" }) });
      await late.locator("summary").press("Enter");
      await expect(open).toHaveCount(0);
      await pick("Deep", 3);
      await pick("Job-ready", 2);
      await expect(open).toHaveCount(0);
      await page.getByRole("button", { name: "Back to the path" }).press("Enter");
      await expect(node(page, /^You are here A late sample/)).toBeFocused();
      await pick("Deep", 3);
      await expect(open).toHaveText(["Early", "Late"]);
    });
  });
}

test("a long word or a right-to-left title keeps its place in the panel and the bar", async ({ page }) => {
  const long = `Unbreakable${"longword".repeat(12)}`;
  const files = {
    ...tinyLesson("sample-persian", "صف چیست؟"),
    ...tinyLesson("sample-word", long),
    ...tinyLesson("sample-after", "Last sample"),
    ...samplePath("word-path", "Word path", [
      {
        id: "One",
        nodes: [
          { id: "persian", title: "P", lesson: "sample-persian" },
          { id: "word", title: "W", lesson: "sample-word", requires: ["persian"] },
          { id: "after", title: "A", lesson: "sample-after", requires: ["word", "persian"] },
        ],
      },
    ]),
  };
  await withVaultFiles(page, files, async () => {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/roadmap?show=word-path");
      const panel = page.locator(width === 1280 ? "aside" : "dialog");
      for (const id of ["word", "after"]) {
        await page.locator(`#node-${id}`).click();
        await expect(panel).toBeVisible();
        const tooWide = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(tooWide, `${id} at ${width}px`).toBe(0);
        await expect(panel.locator("dd bdi", { hasText: "صف چیست؟" })).toHaveCSS("direction", "rtl");
        if (width === 375) await panel.getByRole("button", { name: "Close" }).click();
      }
    }
    await expect(page.locator(".sticky.bottom-0 .truncate")).toHaveCSS("direction", "rtl");
  });
});

for (const width of [1280, 375]) {
  test(`one screen at a time is underlined in the navigation, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.goto("/");
    // Looks at every frame: an underline that fades leaves two of them, for as long as the browser's clock takes.
    await page.evaluate(() => {
      const seen = new Set<string>();
      Object.assign(window, { seen });
      const look = () => {
        const links = [...document.querySelectorAll<HTMLElement>("nav[aria-label=Main] a")];
        const lined = links.filter((link) => !/^rgba\(.*, 0\)$|^transparent$/.test(getComputedStyle(link).borderBottomColor));
        seen.add(lined.map((link) => link.textContent).join(" and "));
        requestAnimationFrame(look);
      };
      look();
    });
    const link = (name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
    const expectCurrent = async (name: string) => {
      await expect(link(name)).toHaveAttribute("aria-current", "page");
      await expect(page.locator("nav[aria-label=Main] [aria-current]")).toHaveCount(1);
    };
    await link("Roadmap").click();
    await expectCurrent("Roadmap");
    await page.getByRole("link", { name: "The long path" }).click();
    await expect(page).toHaveURL(/show=the-long-path/);
    await expectCurrent("Roadmap");
    await link("Today").hover();
    await link("Today").focus();
    await expectCurrent("Roadmap");
    await link("Today").press("Enter");
    await expectCurrent("Today");
    await page.goBack();
    await expectCurrent("Roadmap");
    await page.goForward();
    await expectCurrent("Today");
    // Long enough for a fade that would have started.
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].sort())).toEqual(["Roadmap", "Today"]);
  });
}

test("the panel follows the keyboard, and Escape goes back to the path", async ({ page }) => {
  await page.goto("/roadmap");
  const panel = page.getByRole("complementary");
  await expect(panel.getByRole("heading", { name: "How does a queue work?" })).toBeVisible();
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
    const sheet = page.getByRole("dialog", { name: "How does a queue work?" });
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
      await node(page, /^Sample Waits/).press("Enter");
      await page.getByRole("dialog", { name: "Sample" }).getByRole("button", { name: "Go to “How does a queue work?” first" }).press("Enter");
      const sheet = page.getByRole("dialog", { name: "How does a queue work?" });
      await expect(sheet.getByRole("heading", { name: "How does a queue work?" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(node(page, /First · Next/)).toBeFocused();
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

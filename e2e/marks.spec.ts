import { AxeBuilder } from "@axe-core/playwright";
import type { Page, Request } from "@playwright/test";
import { databaseQuery, expect, goToStep, holdAction, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/marking-what-you-read";
const shots = process.env["SHOTS"];
const phone = { width: 375, height: 812 };
const wide = { width: 1280, height: 800 };

const menu = (page: Page) => page.getByRole("dialog");
const choose = (page: Page, name: string) => menu(page).getByRole("button", { name }).click();
const control = (page: Page, start: string) => page.getByRole("button", { name: `Mark the paragraph “${start}` });
const map = (page: Page) => page.getByRole("navigation", { name: "Marks" });
const looks = (page: Page) =>
  page.locator("mark").evaluateAll((pieces) => pieces.map((piece) => `${piece.dataset["look"] ?? ""}: ${piece.textContent}`));
const saved = () => databaseQuery("select kind, meaning, quote from mark order by created_at");
const shoot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};
/** Nothing that slides in or loads may still move. */
const open = async (page: Page, address = lesson) => {
  await page.goto(address);
  await page.waitForLoadState("networkidle");
};

/** Selects from the first words to the end of the last ones, as a drag with the mouse does. */
async function select(page: Page, first: string, last = first, isBackward = false) {
  await page.evaluate(
    ([first, last, isBackward]) => {
      const find = (words: string) => {
        const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const at = (walker.currentNode as Text).data.indexOf(words);
          if (at >= 0 && walker.currentNode.parentElement?.checkVisibility()) return { node: walker.currentNode, at };
        }
        throw new Error(`"${words}" is not on the page.`);
      };
      const [start, end] = [find(first), find(last)];
      const points = [start.node, start.at, end.node, end.at + last.length] as const;
      if (isBackward) window.getSelection()?.setBaseAndExtent(points[2], points[3], points[0], points[1]);
      else window.getSelection()?.setBaseAndExtent(...points);
    },
    [first, last, isBackward] as const,
  );
}

/** Presses the first line of a highlight, which may have two. */
async function pressMark(page: Page, words = "", clickCount = 1) {
  const { x, y } = await placeOfMark(page, words);
  await page.mouse.click(x, y, { clickCount });
}
const placeOfMark = (page: Page, words: string) =>
  page.locator("mark", { hasText: words }).first().evaluate((piece) => {
    piece.scrollIntoView({ block: "center" });
    const { x = 0, y = 0, width = 0, height = 0 } = piece.getClientRects()[0] ?? {};
    return { x: x + width / 2, y: y + height / 2 };
  });

/** Where some words are on the screen. */
const pointOf = (page: Page, words: string, side: "start" | "middle" | "end" = "middle") =>
  page.evaluate(([words, side]): [number, number] => {
    const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = (walker.currentNode as Text).data.indexOf(words);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + words.length);
      const { left, right, top, height } = range.getBoundingClientRect();
      return [side === "start" ? left + 0.5 : side === "end" ? right - 0.5 : (left + right) / 2, top + height / 2];
    }
    throw new Error(`"${words}" is not on the page.`);
  }, [words, side] as const);

/** Every place on the page that a mark could move, once nothing slides any more. */
const layout = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all(document.getAnimations().map(({ finished }) => finished));
    const texts = [...document.querySelectorAll("main h1, main h2, main [data-from], main [data-from] > .prose *:not(mark)")].map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [element.tagName, ...[x, y + window.scrollY, width, height].map((value) => Math.round(value * 10) / 10)].join(" ");
    });
    return [document.documentElement.scrollHeight, document.documentElement.scrollWidth, ...texts];
  });

test("a selection is highlighted, changed, removed and put back, and it is there after a reload", async ({ page, browser, context }) => {
  await page.setViewportSize(wide);
  await open(page);
  const before = await layout(page);
  await select(page, "Every line looks new");
  await expect(menu(page).getByRole("button")).toHaveText(["Key idea", "Example", "Confusing", "Park a question"]);
  await shoot(page, "wide-selection");
  await choose(page, "Key idea");
  await expect(menu(page)).toHaveCount(0);
  expect(await looks(page)).toEqual(["key-idea: Every line looks new"]);
  await expect.poll(saved).toEqual([{ kind: "highlight", meaning: "key-idea", quote: "Every line looks new" }]);
  expect(await layout(page)).toEqual(before);

  await pressMark(page);
  await expect(menu(page).getByRole("button", { name: "Key idea" })).toHaveAttribute("aria-pressed", "true");
  await choose(page, "Confusing");
  expect(await looks(page)).toEqual(["confusing: Every line looks new"]);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await looks(page)).toEqual(["key-idea: Every line looks new"]);

  await pressMark(page);
  await choose(page, "Remove");
  await expect(page.locator("mark")).toHaveCount(0);
  await expect.poll(saved).toEqual([]);
  await expect(page.getByText("Highlight removed.")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("mark")).toHaveCount(1);
  await expect.poll(saved).toHaveLength(1);

  // Drawn by the server already, here and on another device.
  const response = await page.reload();
  expect(await response?.text()).toContain('data-look="key-idea"');
  expect(await looks(page)).toEqual(["key-idea: Every line looks new"]);
  const other = await browser.newContext({ storageState: await context.storageState(), viewport: phone });
  const otherPage = await other.newPage();
  await otherPage.goto(new URL(lesson, page.url()).href);
  expect(await looks(otherPage)).toEqual(["key-idea: Every line looks new"]);
  await other.close();
});

test("selections over bold, code, links, paragraphs and other highlights", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  const before = await layout(page);
  // From the first paragraph to the link in the second, over bold and code, and from the end to the start.
  await select(page, "it says nothing", "the rest of the page", true);
  await choose(page, "Key idea");
  await select(page, "the whole paragraph");
  await choose(page, "Example");
  await select(page, "whole paragraph", ", and only then");
  await choose(page, "Confusing");
  expect(await looks(page)).toEqual([
    "key-idea: it says nothing any more.",
    "key-idea: A better habit is to ",
    "key-idea: read ",
    "example: the ",
    "example: whole paragraph",
    "confusing:  first",
    "confusing: , and only then",
    "key-idea:  to look back. What did it say? Mark ",
    "key-idea: that thing",
    "key-idea: , and leave ",
    "key-idea: the rest of the page",
  ]);
  await select(page, "The main idea is often", "tell it to a friend.");
  await choose(page, "Example");
  await expect.poll(async () => (await saved()).length).toBe(4);
  expect(await layout(page)).toEqual(before);
  await shoot(page, "wide-overlaps");

  // The shorter of two is the one that is pressed.
  await pressMark(page, "whole paragraph");
  await expect(menu(page).getByRole("button", { name: "Example" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await pressMark(page, "A better habit");
  await expect(menu(page).getByRole("button", { name: "Key idea" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");

  // A double click takes a word, and a triple click a paragraph without what comes after it.
  await page.getByText("After ten pages").dblclick({ position: { x: 60, y: 12 } });
  const word = await page.evaluate(() => window.getSelection()?.toString().trim());
  await choose(page, "Confusing");
  await expect.poll(async () => (await saved()).at(-1)).toMatchObject({ quote: word });
  expect(word).toMatch(/^\S+$/);
  await pressMark(page, "The main idea is often", 3);
  await choose(page, "Key idea");
  await expect.poll(async () => (await saved()).at(-1)).toMatchObject({ quote: "The main idea is often in the first line or the last." });
});

test("nothing is offered for a selection that starts in a scene or a board, or outside the lesson's text", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "What stays with you");
  await page.waitForTimeout(400);
  await expect(menu(page)).toHaveCount(0);
  await goToStep(page, 3);
  const scene = page.getByRole("region", { name: "Tokenizer" });
  await expect(scene).toBeVisible();
  await page.evaluate(() => {
    const [scene, after] = [document.querySelector("[data-scene]"), [...document.querySelectorAll("[data-from]")].at(-1)];
    if (scene && after) window.getSelection()?.setBaseAndExtent(scene, 0, after, 1);
  });
  await page.waitForTimeout(400);
  await expect(menu(page)).toHaveCount(0);
  // The other way round, what is marked ends where the scene begins.
  await page.evaluate(() => {
    const [scene, text] = [document.querySelector("[data-scene]"), document.querySelector("[data-from] p")?.firstChild];
    if (scene && text) window.getSelection()?.setBaseAndExtent(text, 0, scene, 1);
  });
  await choose(page, "Example");
  await expect.poll(async () => (await saved()).at(-1)).toMatchObject({ quote: expect.stringMatching(/^A mark belongs.*characters you chose\.$/s) });
  await goToStep(page, 2);
  await page.evaluate(() => {
    const [board, text] = [document.querySelector("figure, [data-board], svg[role=img]"), document.querySelector("[data-from] p")?.firstChild];
    if (!board || !text) throw new Error("There is no board.");
    window.getSelection()?.setBaseAndExtent(board, 0, text, 5);
  });
  await page.waitForTimeout(400);
  await expect(menu(page)).toHaveCount(0);
});

test("by keyboard: a whole paragraph is marked, its highlight is changed, and the arrows still turn the steps", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await control(page, "A better habit").focus();
  await page.keyboard.press("Enter");
  await expect(menu(page).getByRole("button", { name: "Key idea" })).toBeFocused();
  await expect(menu(page).getByRole("button")).toHaveText(["Key idea", "Example", "Confusing", "I stopped here", "Park a question"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(control(page, "A better habit")).toBeFocused();
  await expect.poll(saved).toMatchObject([{ meaning: "example", quote: expect.stringMatching(/^A better habit.*as it was\.$/s) }]);

  // The highlight is a stop of its own, right before the paragraph's control and the link in it.
  await page.locator("mark").first().focus();
  await page.keyboard.press("Enter");
  await expect(menu(page).getByRole("button", { name: "Key idea" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("mark").first()).toBeFocused();
  expect((await looks(page))[0]).toMatch(/^key-idea/);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.locator("mark").first()).toBeFocused();

  // Read out where it begins and ends, with its meaning.
  const heard = await page.locator("main").ariaSnapshot();
  expect(heard).toMatch(/\[Key idea: ?\]?.*A better habit/s);

  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
});

test("the lesson opens at its stop mark, until the learner goes past its step", async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page);
  await goToStep(page, 3);
  await expect(page.getByText("o200k_base")).toBeVisible();
  const before = await layout(page);
  await control(page, "Look at the pieces above").click();
  await choose(page, "I stopped here");
  await expect(page.getByText("The lesson opens here next time.")).toBeVisible();
  expect(await layout(page)).toEqual(before);
  await expect.poll(async () => (await saved()).length).toBe(1);
  // Going back does not take it away, and moves the saved place.
  await goToStep(page, 1);
  await expect.poll(() => databaseQuery("select cardinality(trail) as steps from lesson_progress")).toEqual([{ steps: 1 }]);

  const nodes = [{ id: "marking", title: "Marking", lesson: "marking-what-you-read", depth: "job-ready", minutes: 15, difficulty: 1, requires: [] }];
  const roadmap = JSON.stringify({ id: "marks-path", title: "Marks path", layers: [{ id: "one", title: "One", nodes }] });
  await withVaultFiles(page, { "Roadmaps/marks-path.yaml": roadmap }, async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "25 minutes" }).click();
    await page.getByRole("link", { name: "Resume", exact: true }).click();
    await expect(page.getByText("Step 3 of 4")).toBeVisible();
    await expect(page.locator("[data-from]", { hasText: "Look at the pieces above" })).toBeFocused();
    await expect(page.locator("[data-from]", { hasText: "Look at the pieces above" })).toBeInViewport({ ratio: 1 });
  });
  await page.goto(lesson);
  await expect(page.getByText("Step 3 of 4")).toBeVisible();
  const paragraph = page.locator("[data-from]", { hasText: "Look at the pieces above" });
  await expect(paragraph).toBeFocused();
  await expect(paragraph).toBeInViewport({ ratio: 1 });
  await expect(paragraph).toContainText("You stopped here.");
  await page.waitForLoadState("networkidle");
  await expect(paragraph).toBeInViewport({ ratio: 1 });
  await shoot(page, "phone-stopped");

  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByText("Step 4 of 4")).toBeVisible();
  await expect.poll(saved).toEqual([]);
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByText("You stopped here.")).toHaveCount(0);
});

test("a second stop mark replaces the first, and it can be taken away", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await control(page, "A reader with a pen").click();
  await choose(page, "I stopped here");
  await control(page, "The main idea is often").click();
  await choose(page, "I stopped here");
  await expect(page.getByText("You stopped here.")).toHaveCount(1);
  await expect.poll(async () => (await saved()).length).toBe(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("[data-from]", { hasText: "A reader with a pen" })).toContainText("You stopped here.");
  await control(page, "A reader with a pen").click();
  await choose(page, "I stopped here");
  await expect(page.getByText("You stopped here.")).toHaveCount(0);
  await expect.poll(saved).toEqual([]);
});

/** Marks on three steps, and one whose text is no longer in the lesson. */
async function putMarks() {
  const rows = [
    ["highlight", "'key-idea'", "Read a paragraph to its end before you decide which of its words to keep", "The choice of what to mark is what does the work"],
    ["highlight", "'example'", "A queue at the back of the shop shows why the order of the marks matters too", "With thirty you leave before the end of the queue."],
    ["stop", "null", "همین کار را با یک متن فارسی هم می‌شود کرد و جهت متن فرقی نمی‌کند", "همان جمله کافی است تا بقیه را به یاد بیاورید."],
    ["highlight", "'confusing'", "A step of long ago", "A sentence that somebody took out of the lesson since."],
  ];
  for (const [kind, meaning, title, quote] of rows)
    await databaseQuery(`insert into mark (id, learner_id, lesson_id, kind, meaning, step_title, quote, before, after)
      select gen_random_uuid(), id, 'marking-what-you-read', '${kind}', ${meaning}, '${title}', '${quote}', '', '' from learner`);
}

test("the margin map shows the marks of each step and goes to them", async ({ page }) => {
  await page.setViewportSize(wide);
  await putMarks();
  await open(page, `${lesson}?step=2`);
  await expect(map(page).getByRole("button")).toHaveCount(4);
  await shoot(page, "wide-map");
  // Into the text under the hood of another step, which opens for it.
  await map(page).getByRole("button", { name: /^Key idea, step 1/ }).click();
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(page.locator("mark")).toBeInViewport();
  await expect(page.locator("mark")).toBeFocused();
  await shoot(page, "wide-hood");
  await map(page).getByRole("button", { name: /its text has changed/ }).click();
  await expect(menu(page)).toContainText("A sentence that somebody took out");
  await choose(page, "Remove");
  await expect(map(page).getByRole("button")).toHaveCount(3);
  await map(page).getByRole("button", { name: /^You stopped here, step 4/ }).click();
  await expect(page.getByText("You stopped here.")).toBeAttached();
  await shoot(page, "wide-persian");
});

test("on a phone the marks are a list", async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page);
  const list = page.getByRole("button", { name: /^Marks/ });
  // It shares the line of the steps, so the lesson starts no lower for it.
  const steps = page.getByRole("navigation", { name: "Steps" }).getByRole("button");
  expect((await list.boundingBox())?.y).toBe((await steps.boundingBox())?.y);
  await list.click();
  await expect(page.getByText("No marks yet.")).toBeVisible();
  await putMarks();
  await open(page, `${lesson}?step=1`);
  await expect(map(page)).toBeHidden();
  await list.click();
  await expect(page.locator("#marks-list").getByRole("button")).toHaveCount(4);
  await shoot(page, "phone-list");
  await page.locator("#marks-list").getByRole("button", { name: /Example, step 2/ }).click();
  await expect(page.getByText("Step 2 of 4")).toBeVisible();
  await expect(page.locator("mark")).toBeInViewport({ ratio: 1 });
  await shoot(page, "phone-went");
});

test("a mark that cannot be saved stays on the screen and says so, and goes in with a second try", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await page.route("**/lessons/**", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await select(page, "Every line looks new");
  await choose(page, "Key idea");
  await expect(page.getByText("Your marks could not be saved.")).toBeVisible();
  await expect(page.locator("mark")).toHaveCount(1);
  await shoot(page, "wide-failed");
  await page.unroute("**/lessons/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Your marks could not be saved.")).toHaveCount(0);
  await expect.poll(async () => (await saved()).length).toBe(1);
});

test("a lesson that has changed opens again only once the marks are saved", async ({ page, context }) => {
  test.slow();
  const other = await context.newPage();
  const file = (steps: string) => ({
    "Lessons/sample-marks/lesson.md": `---\nid: sample-marks\ntitle: A sample\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n${steps}`,
  });
  const steps = "## First\n\nSome words to keep.\n\n## Last\n\nMore words.\n";
  await withVaultFiles(other, file(steps), async () => {
    await open(page, "/lessons/sample-marks");
    const isAboutMarks = "\"remove\"";
    await page.route("**/lessons/**", (route) => (route.request().postData()?.includes(isAboutMarks) ? route.abort() : route.fallback()));
    await select(page, "words to keep");
    await choose(page, "Key idea");
    await expect(page.getByText("Your marks could not be saved.")).toBeVisible();
    await withVaultFiles(other, file(`${steps}\n## Added\n\nEven more.\n`), async () => {
      await page.getByRole("button", { name: "Next step" }).click();
      const again = page.getByRole("button", { name: "Open it again" });
      // Still blocked: the page stays, with the mark on it.
      const failed = page.waitForEvent("requestfailed");
      await again.click();
      await failed;
      await expect(again).toBeEnabled();
      await expect(page.getByText("Step 2 of 2")).toBeVisible();
      expect(await saved()).toEqual([]);
      await page.unroute("**/lessons/**");
      await again.click();
      await expect(page.getByText("Step 2 of 3")).toBeVisible();
      await goToStep(page, 1);
      expect(await looks(page)).toEqual(["key-idea: words to keep"]);
      expect(await saved()).toHaveLength(1);
    });
  });
});

test("Today and the lesson both go on at the stop mark", async ({ page }) => {
  await open(page, "/lessons/how-queues-work");
  await goToStep(page, 3);
  await page.getByRole("button", { name: /^Mark the paragraph/ }).first().click();
  await choose(page, "I stopped here");
  await expect.poll(saved).toHaveLength(1);
  await goToStep(page, 2);
  await page.getByRole("link", { name: "Today" }).click();
  await page.getByRole("button", { name: "10 minutes" }).click();
  await expect(page.getByText("6 minutes, steps 3 to 5 of 5")).toBeVisible();
  await expect(page.getByText("You stopped at step 3. You have 10 minutes, and what is left of this 10-minute lesson takes about 6.")).toBeVisible();
  await shoot(page, "today-stop");
  // The address of a part that ends before the stop mark is an old one: the session is the rest.
  await open(page, "/lessons/how-queues-work?until=2");
  await expect(page.getByText("Step 3 of 5")).toBeVisible();
});

test("the dots win over the menu of a selection", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "Every line looks new");
  await expect(menu(page)).toHaveAccessibleName("Highlight the selected text");
  await control(page, "A better habit").click();
  await expect(menu(page)).toHaveAccessibleName("Mark this paragraph");
  // Longer than the wait before a selection is offered.
  await page.waitForTimeout(600);
  await expect(menu(page)).toHaveAccessibleName("Mark this paragraph");
  await choose(page, "I stopped here");
  await expect.poll(saved).toMatchObject([{ kind: "stop" }]);
  await page.waitForTimeout(600);
  await expect(menu(page)).toHaveCount(0);
});

for (const { from, opened } of [
  { from: "the highlight", opened: "Change this highlight" },
  { from: "the dots", opened: "Mark this paragraph" },
])
  test(`text selected while the menu of ${from} is open is what gets marked`, async ({ page }) => {
    await page.setViewportSize(wide);
    await open(page);
    await control(page, "A reader with a pen").click();
    await choose(page, "Key idea");
    if (from === "the dots") await control(page, "A reader with a pen").click();
    else await page.mouse.click(...(await pointOf(page, "A reader")));
    await expect(menu(page)).toHaveAccessibleName(opened);
    await page.mouse.move(...(await pointOf(page, "pen marks", "start")));
    await page.mouse.down();
    await page.mouse.move(...(await pointOf(page, "marks too much", "end")), { steps: 5 });
    await page.mouse.up();
    await expect(menu(page)).toHaveAccessibleName("Highlight the selected text");
    await choose(page, "Confusing");
    expect(await looks(page)).toEqual([
      "key-idea: A reader with a ",
      "confusing: pen marks too much",
      expect.stringMatching(/^key-idea:  on the first page\..*any more\.$/s),
    ]);
  });

for (const way of ["mouse", "keyboard"])
  test(`every highlight under others can be changed: ${way}`, async ({ page }) => {
    await page.setViewportSize(wide);
    await open(page);
    // The first one is under the two others from end to end, and starts where the second does.
    for (const [first, last, look] of [["Every line looks new", "Every line looks new", "Key idea"], ["Every line looks", "Every line looks", "Example"], ["line looks", " new", "Confusing"]] as const) {
      await select(page, first, last);
      await choose(page, look);
    }
    const press = async (name: string) => {
      const button = menu(page).getByRole("button", { name });
      if (way === "mouse") await button.click();
      else {
        await button.focus();
        await page.keyboard.press("Enter");
      }
    };
    if (way === "mouse") await pressMark(page);
    else {
      await page.locator("mark").first().focus();
      await page.keyboard.press("Enter");
    }
    await expect(menu(page).getByRole("button", { name: "Example" })).toHaveAttribute("aria-pressed", "true");
    await shoot(page, `wide-stack-${way}`);
    await press("Other highlight here");
    await expect(menu(page).getByRole("button", { name: "Key idea" })).toHaveAttribute("aria-pressed", "true");
    if (way === "keyboard") {
      await expect(menu(page).getByRole("button", { name: "Key idea" })).toBeFocused();
      // The arrows do not turn the step from in here.
      await page.keyboard.press("ArrowRight");
      await expect(menu(page)).toBeVisible();
      await expect(page.getByText("Step 1 of 4")).toBeVisible();
    }
    await press("Remove");
    await expect.poll(async () => (await saved()).length).toBe(2);
    expect(await saved()).not.toContainEqual(expect.objectContaining({ meaning: "key-idea" }));
  });

test("a highlight inside a link is changed from the map", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "rest of the page");
  await choose(page, "Key idea");
  await map(page).getByRole("button").click();
  await expect(menu(page)).toHaveAccessibleName("Change this highlight");
  await choose(page, "Confusing");
  expect(await looks(page)).toEqual(["confusing: rest of the page"]);
  await expect(page.getByRole("link", { name: "rest of the page" })).toHaveAttribute("href", "https://example.com/rest");
  await goToStep(page, 2);
  await map(page).getByRole("button").click();
  await choose(page, "Remove");
  await expect(page.locator("mark")).toHaveCount(0);
});

test("leaving and coming back with the browser's Back button shows the new mark", async ({ page }) => {
  await open(page);
  await select(page, "Every line looks new");
  await choose(page, "Key idea");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page.locator("mark")).toHaveCount(1);
});

for (const [late, isLate] of [
  ["the reply that drops the old copy", (request: Request) => new URL(request.url()).pathname === "/"],
  ["the save of the mark", (request: Request) => (request.postData() ?? "").includes('"quote"')],
] as const) {
  test(`coming back before ${late} has arrived shows the new mark`, async ({ page }) => {
    const { isHeld, letThrough } = await holdAction(page, isLate);
    await open(page);
    await select(page, "Every line looks new");
    await choose(page, "Key idea");
    await page.getByRole("link", { name: "Today" }).click();
    await expect(page).toHaveURL("/");
    await isHeld();
    await page.goBack();
    await expect(page).not.toHaveURL("/");
    letThrough();
    await expect(page.locator("mark")).toHaveCount(1);
  });
}

for (const [size, viewport] of Object.entries({ phone, wide })) {
  test(`marks and their menu fit and pass axe in both themes: ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await putMarks();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await databaseQuery("delete from mark where before <> ''");
      await open(page, `${lesson}?step=1`);
      await select(page, "Every line looks new");
      await choose(page, "Key idea");
      await select(page, "read the whole", "paragraph first");
      await choose(page, "Example");
      await select(page, "is often in the first line");
      await choose(page, "Confusing");
      await control(page, "A better habit").click();
      await expect(menu(page)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      if (size === "phone") {
        const small = await page.locator("main button:visible, [popover] button").evaluateAll((buttons) =>
          buttons.flatMap((button) => {
            const { width, height, left, right } = button.getBoundingClientRect();
            return width >= 44 && height >= 44 && left >= 0 && right <= 375 ? [] : [`${button.outerHTML.slice(0, 90)} ${width}x${height} ${left}-${right}`];
          }),
        );
        expect(small).toEqual([]);
      }
      await shoot(page, `${size}-${colorScheme}`);
    }
  });
}

test.describe("on a touch screen", () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test("the system's own selection menu keeps its place, and a tap marks the text", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.addEventListener("contextmenu", (event) => { document.body.dataset["ownMenu"] = event.defaultPrevented ? "stopped" : "free"; });
    });
    for (const words of ["Every line looks new", "tell it to a friend."]) {
      await select(page, words);
      await expect(menu(page)).toBeVisible();
      const { text, selected, own } = await page.evaluate(() => {
        const selection = window.getSelection();
        const box = ({ top, bottom }: DOMRect) => ({ top, bottom });
        const ours = document.querySelector("[popover]");
        if (!selection || !ours) throw new Error("There is no selection or no menu.");
        selection.anchorNode?.parentElement?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        return { text: selection.toString(), selected: box(selection.getRangeAt(0).getBoundingClientRect()), own: box(ours.getBoundingClientRect()) };
      });
      // The selection stays, so the system's menu does too, with room for it above or below.
      expect(text).toBe(words);
      expect(Math.max(own.top - selected.bottom, selected.top - own.bottom)).toBeGreaterThan(0);
      expect(await page.locator("body").getAttribute("data-own-menu")).toBe("free");
      await menu(page).getByRole("button", { name: "Example" }).tap();
      await expect(menu(page)).toHaveCount(0);
    }
    expect(await looks(page)).toEqual(["example: Every line looks new", "example: tell it to a friend."]);
    const { x, y } = await placeOfMark(page, "tell it to a friend.");
    await page.touchscreen.tap(x, y);
    await expect(menu(page).getByRole("button", { name: "Remove" })).toBeVisible();
    await shoot(page, "touch-highlight");

    // The system selects words with a long press, and moves the ends of a selection, without a click.
    await select(page, "it to a");
    await expect(menu(page)).toHaveAccessibleName("Highlight the selected text");
    await menu(page).getByRole("button", { name: "Confusing" }).tap();
    expect(await looks(page)).toEqual(["example: Every line looks new", "example: tell ", "confusing: it to a", "example:  friend."]);
  });
});

for (const [width, height] of [[640, 900], [768, 1024], [1180, 820]] as const)
  test.describe(`on a touch screen ${width} px wide`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("dots and marks are big enough for a finger, and nothing sticks out", async ({ page }) => {
      await putMarks();
      await open(page, `${lesson}?step=2`);
      await expect(map(page)).toBeHidden();
      await page.getByRole("button", { name: /^Marks/ }).tap();
      const marks = page.locator("#marks-list");
      await expect(marks.getByRole("button")).toHaveCount(4);
      await shoot(page, `touch-${width}`);
      for (const button of [...(await marks.getByRole("button").all()), ...(await page.getByRole("button", { name: /^Mark the paragraph/ }).all())]) {
        const { x = -1, width: across = 0, height: down = 0 } = (await button.boundingBox()) ?? {};
        expect(Math.min(across, down)).toBeGreaterThanOrEqual(44);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + across).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
  });

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { answerFixtureQuestions, databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const shots = process.env["SHOTS"];
const phone = { width: 375, height: 812 };
const wide = { width: 1280, height: 800 };
const sheet = "/notes/how-queues-work";
const hostile = "# Mine\n\n**Bold** and [[Other note]] and <script>window.broken = true</script>\n\n- one\n- two\n\n```\nopen fence";

const field = (page: Page) => page.getByRole("textbox", { name: "Your notes on this lesson" });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const savedNotes = async () => (await databaseQuery("select text from own_notes")).map((row) => (row as { text: string }).text);
const shoot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const open = async (page: Page, address: string) => {
  await page.goto(address);
  await page.waitForLoadState("networkidle");
};
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
async function expectAxe(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    // Colours that are still fading into the other theme would be measured halfway.
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => { requestAnimationFrame(resolve); });
      do {
        await frame();
        await frame();
      } while (document.getAnimations().some(({ playState }) => playState === "running")); // Closed details keep their finished ones.
    });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.flatMap(({ id, nodes }) => nodes.map(({ html, failureSummary }) => `${id}: ${html} ${failureSummary}`)), colorScheme).toEqual([]);
  }
}

const own = (page: Page) => page.getByRole("region", { name: "Own notes" });
const start = () => databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail) select id, 'how-queues-work', '{a}' from learner");
/** Nothing that is sent arrives, until the function it gives is called. */
async function cutOff(page: Page) {
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  return () => page.unroute("**/*");
}
/**
 * From here on this tab gets no reply, and what it sends arrives only with `arrives`. It holds inside the page, because a
 * tab that closes tries once more to save, and by then the browser may have forgotten that the tab was offline.
 */
const loseReplies = (page: Page, { arrives = false } = {}) =>
  page.evaluate((arrives) => {
    const send = window.fetch.bind(window);
    window.fetch = async (...request) => {
      if (arrives) await send(...request);
      throw new TypeError("Failed to fetch");
    };
  }, arrives);

/** What a learner leaves behind in some weeks, straight in the database. */
async function learnALot() {
  await databaseQuery(`insert into lesson_progress (learner_id, lesson_id, trail) select id, lesson, '{a}' from learner, unnest(array['how-queues-work', 'marking-what-you-read']) lesson`);
  await answerFixtureQuestions();
  const quote = (words: string) => words.replaceAll("'", "''");
  const marks = [
    ["marking-what-you-read", "key-idea", "Read a paragraph to its end before you decide which of its words to keep", "Every line looks new, so every line looks important. After ten pages the colour is everywhere, and it says nothing any more."],
    ["marking-what-you-read", "key-idea", "همین کار را با یک متن فارسی هم می‌شود کرد و جهت متن فرقی نمی‌کند", "فردا که برگردید، همان جمله کافی است تا بقیه را به یاد بیاورید."],
    ["marking-what-you-read", "example", "A queue at the back of the shop shows why the order of the marks matters too", "Think of your marks as people in a queue. The first mark is served first when you come back, and the last mark waits for its turn."],
    ["marking-what-you-read", "confusing", "Gone", "A sentence that nobody will find in this lesson again, because its author has rewritten the step it stood in."],
    ["how-queues-work", "key-idea", "Wait your turn", "Things join at the back and leave from the front."],
  ];
  for (const [lesson, meaning, step, words] of marks as [string, string, string, string][]) {
    await databaseQuery(`insert into mark (id, learner_id, lesson_id, kind, meaning, step_title, quote, before, after) select gen_random_uuid(), id, '${lesson}', 'highlight', '${meaning}', '${quote(step)}', '${quote(words)}', '', '' from learner`);
  }
  await databaseQuery(`insert into parked_question (id, learner_id, lesson_id, ref, step_title, quote, before, after, question, own_answer, answer, sources) select gen_random_uuid(), id, lesson, ref, 'Wait your turn', '', '', '', question, own, answer, sources::jsonb from learner, (values
    ('how-queues-work', 'qaaab', 'When would I not want a fair queue, for example in a hospital or for a web server that is under load?', 'When some work is more urgent.', 'Use a **priority queue**:\n\n- urgent work goes first\n- the rest waits, see \`heapq\`', '["https://example.com/queues", "The Sample Handbook, chapter 3"]'),
    ('how-queues-work', 'qaaac', 'Is a stack ever fair?', null, null, null)) as asked (lesson, ref, question, own, answer, sources)`);
  await databaseQuery(`insert into exercise_attempt (learner_id, lesson_id, exercise_id, passed, duration_ms, code) select id, 'how-queues-work', 'take-next', true, 5, E'def take_next(queue):\\n    if not queue:\\n        return None\\n    # The one who came first leaves first, and everyone else moves up by one place in the queue.\\n    return queue.pop(0)\\n' from learner`);
}

test("the cheat sheet has everything, links to its places, and gives no open answer away", async ({ page }) => {
  await learnALot();
  await page.setViewportSize(wide);
  await open(page, "/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Notes" }).click();
  const here = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Notes" });
  await expect(here).toHaveAttribute("aria-current", "page");
  await expect(here).not.toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  await page.getByRole("link", { name: "How does a queue work?" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How does a queue work?");
  expect(await page.locator("main h2").allTextContents()).toEqual(["Highlights", "Own notes", "Questions", "Answers to review", "Your code"]);
  const main = page.getByRole("main");
  for (const words of ["Things join at the back", "When some work is more urgent.", "priority queue", "1 question still open", "return queue.pop(0)"]) await expect(main).toContainText(words);
  await expect(main).not.toContainText("Is a stack ever fair?");
  await shoot(page, "sheet-wide");
  await expectAxe(page);
  await page.getByRole("region", { name: "Key idea" }).getByRole("link", { name: "Step 1 of the lesson" }).click();
  await expect(page).toHaveURL(/\/lessons\/how-queues-work/);
  await expect(page.getByRole("heading", { name: "Wait your turn" })).toBeVisible();

  await open(page, "/notes/marking-what-you-read");
  expect(await page.locator("main h3").allTextContents()).toEqual(["Key idea", "Example", "Confusing"]);
  await expect(page.getByText("Its text has changed.")).toBeVisible();
  await page.setViewportSize(phone);
  await expect(page.getByRole("region", { name: "Key points" }).locator("code")).toHaveText("==two signs==");
  await shoot(page, "sheet-marks-phone");
  await open(page, sheet);
  expect(await fits(page)).toBe(true);
  await shoot(page, "sheet-phone");
  await expectAxe(page);
});

test("own notes save by themselves, show as text and survive a reload", async ({ page }) => {
  await learnALot();
  await page.setViewportSize(phone);
  await open(page, sheet);
  await press(page, "Write a note");
  await expect(field(page)).toBeFocused();
  await page.keyboard.insertText(hostile);
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(await savedNotes()).toEqual([hostile]);
  await shoot(page, "own-notes-writing-phone");
  await expectAxe(page);
  await press(page, "Done");
  await expect(own(page).locator("strong")).toHaveText("Bold");
  await expect(own(page).getByRole("button", { name: "Edit" })).toBeFocused();
  await expect(own(page)).toContainText("[[Other note]] and <script>");
  await expect(own(page).getByRole("link")).toHaveCount(0);
  expect(await page.evaluate(() => "broken" in window)).toBe(false);
  // The parts after it are still parts of the page.
  await expect(page.getByRole("heading", { name: "Your code" })).toBeVisible();
  await page.reload();
  await expect(own(page).locator("strong")).toHaveText("Bold");
});

test("Edit goes on at the end of the notes, and shows it", async ({ page }) => {
  await start();
  const lines = Array.from({ length: 80 }, (_, index) => `Line ${index + 1}`).join("\n");
  await databaseQuery(`insert into own_notes (learner_id, lesson_id, text, version) select id, 'how-queues-work', '${lines}', 1 from learner`);
  await page.setViewportSize(phone);
  await open(page, sheet);
  await press(page, "Edit");
  await expect(field(page)).toBeFocused();
  const fromEnd = () => field(page).evaluate((element: HTMLTextAreaElement) => element.scrollHeight - element.clientHeight - element.scrollTop);
  expect(await fromEnd()).toBeLessThan(2);
  const box = await field(page).boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(phone.height);
  await page.keyboard.type("!");
  await expect(field(page)).toHaveValue(`${lines}!`);
});

test("the cursor stays where the learner puts it in notes that a reload brought back", async ({ page }) => {
  await start();
  await open(page, sheet);
  const goOnline = await cutOff(page);
  await press(page, "Write a note");
  await field(page).fill("one two");
  await expect(page.getByText("could not be saved")).toBeVisible();
  await page.reload();
  await expect(field(page)).toHaveValue("one two");
  await field(page).focus();
  await field(page).evaluate((element: HTMLTextAreaElement) => { element.setSelectionRange(3, 3); });
  await page.keyboard.type("!?");
  await expect(field(page)).toHaveValue("one!? two");
  await goOnline();
});

test("a failed save keeps the words, also over a reload", async ({ page }) => {
  await open(page, sheet.replace("/notes", "/lessons"));
  await open(page, sheet);
  await press(page, "Write a note");
  await page.context().setOffline(true);
  await page.keyboard.type("Written on a train");
  await expect(page.getByText("Your notes could not be saved. Your words are still here.")).toBeVisible();
  await shoot(page, "own-notes-failed");
  await page.context().setOffline(false);
  await expect.poll(savedNotes).toEqual(["Written on a train"]);

  // The server cannot be reached, but the page can be read again.
  await page.route("**/notes/**", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await field(page).fill("Written on a second train");
  await expect(page.getByText("Your notes could not be saved.")).toBeVisible();
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(field(page)).toHaveValue("Written on a second train");
  await page.unroute("**/notes/**");
  await press(page, "Try again");
  await expect.poll(savedNotes).toEqual(["Written on a second train"]);
});

test("the workspace and the cheat sheet in another tab never overwrite each other", async ({ page, context }) => {
  await page.setViewportSize(wide);
  await open(page, "/lessons/how-queues-work?step=4");
  const other = await context.newPage();
  await open(other, sheet);
  await page.getByRole("tab", { name: "Notes" }).click();
  await field(page).fill("From the workspace");
  await expect.poll(savedNotes).toEqual(["From the workspace"]);
  await shoot(page, "workspace-notes-wide");
  await expectAxe(page);
  await page.setViewportSize(phone);
  // One row, also with five tabs.
  await expect(page.getByRole("tab")).toHaveCount(5);
  const rows = () => page.getByRole("tab").evaluateAll((tabs) => new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))).size);
  await expect.poll(rows).toBe(1);
  expect(await fits(page)).toBe(true);
  await shoot(page, "workspace-notes-phone");

  await press(other, "Write a note");
  await field(other).fill("From the cheat sheet");
  await expect(other.getByText("These notes were also changed")).toBeVisible();
  expect(await savedNotes()).toEqual(["From the workspace"]);
  await shoot(other, "own-notes-conflict");
  await expectAxe(other);
  await press(other, "Keep both");
  await expect.poll(savedNotes).toEqual(["From the cheat sheet\n\nFrom the workspace"]);
});

test("the search finds words anywhere, without the server, and shows them", async ({ page }) => {
  await learnALot();
  await page.setViewportSize(phone);
  await open(page, "/notes");
  await shoot(page, "notes-phone");
  await expectAxe(page);
  const search = page.getByRole("searchbox", { name: "Search your notes" });
  let requests = 0;
  page.on("request", () => { requests++; });
  await search.pressSequentially("MARK queue");
  await expect(page.getByText("Found in 1 lesson.")).toBeVisible();
  await expect(page.locator("main mark").first()).toHaveText(/mark/i);
  expect(requests).toBe(0);
  await shoot(page, "search-phone");
  await expectAxe(page);
  // Without the half space, and with an Arabic letter.
  await search.fill("بياوريد");
  await expect(page.locator("main mark")).toHaveText("بیاورید");
  await search.fill("nowhere at all");
  await expect(page.getByText("Nothing found.")).toBeVisible();
  await search.fill("heapq");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/notes\/how-queues-work#question-/);
  await expect(page.getByRole("heading", { name: /When would I not want/ })).toBeInViewport();
  await page.goBack();
  await expect(search).toHaveValue("heapq");
  await expect(page.getByText("Found in 1 lesson.")).toBeVisible();
  await page.setViewportSize(wide);
  await shoot(page, "search-wide");
});

test("the server never gets the search words, also after a reload", async ({ page }) => {
  await learnALot();
  await open(page, "/notes");
  const sent: string[] = [];
  page.on("request", (request) => { sent.push([request.url(), JSON.stringify(request.headers()), request.postData()].join(" ")); });
  const search = page.getByRole("searchbox", { name: "Search your notes" });
  await search.fill("heapq & 100%");
  await search.fill("heapq");
  await page.reload();
  await expect(search).toHaveValue("heapq");
  await expect(page.getByText("Found in 1 lesson.")).toBeVisible();
  await page.locator("main").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/notes\/how-queues-work/);
  await page.goBack();
  await expect(search).toHaveValue("heapq");
  await page.waitForLoadState("networkidle");
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.filter((request) => request.includes("heapq"))).toEqual([]);
  await search.fill("");
  await expect(page).toHaveURL("/notes");
});

test("a lesson that left the vault or is broken still shows the learner's own part", async ({ page }) => {
  await learnALot();
  await databaseQuery("update mark set lesson_id = 'gone-lesson' where lesson_id = 'how-queues-work'");
  await databaseQuery("update parked_question set lesson_id = 'broken-lesson'");
  await withVaultFiles(page, { "Lessons/broken-lesson/lesson.md": "---\nid: broken-lesson\n---\n" }, async () => {
    await open(page, "/notes/gone-lesson");
    await expect(page.getByText("This lesson can’t be opened now.")).toBeVisible();
    await expect(page.getByText("Things join at the back")).toBeVisible();
    await press(page, "Write a note");
    await field(page).fill("Still mine");
    await expect.poll(savedNotes).toEqual(["Still mine"]);
    await open(page, "/notes/broken-lesson");
    await expect(page.getByText("When some work is more urgent.")).toBeVisible();
    expect((await page.goto("/notes/never-was"))?.status()).toBe(404);
  });
});

test("on paper it is black on white, without what is only for the screen", async ({ page }) => {
  await learnALot();
  await databaseQuery(`insert into own_notes (learner_id, lesson_id, text, version) select id, lesson, E'## Before the talk\\n\\nSay it in **one sentence** first.', 1 from learner, unnest(array['how-queues-work', 'marking-what-you-read']) lesson`);
  await open(page, sheet);
  await page.getByRole("radio", { name: "Dark theme" }).check();
  await page.emulateMedia({ media: "print" });
  const colours = await page.evaluate(() => {
    const { color, backgroundColor } = getComputedStyle(document.body);
    return { color, backgroundColor };
  });
  expect(colours).toEqual({ color: "rgb(0, 0, 0)", backgroundColor: "rgb(255, 255, 255)" });
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.locator("main button:visible")).toHaveCount(0);
  await expect(page.getByText("one sentence")).toBeVisible();
  if (!shots) return;
  await page.pdf({ path: `${shots}/how-queues-work.pdf`, format: "A4", preferCSSPageSize: true });
  await open(page, "/notes/marking-what-you-read");
  await page.pdf({ path: `${shots}/marking.pdf`, format: "A4", preferCSSPageSize: true });
});

test("a note from Obsidian is in Notes and in its search, and cannot be changed here", async ({ page }) => {
  const persian = "Notes/Mine/هفته ۱/یادداشت من.md";
  const files = {
    "Notes/Mine/Queue rules.md": "---\ntags: [a]\n---\n# Rules\n\nThe **turnstile** counts who enters.\n\n[[Other]] <script>window.broken = true</script>\n",
    [persian]: "صف یعنی هر که زودتر آمد.\n",
  };
  await withVaultFiles(page, files, async () => {
    await open(page, "/notes");
    await expect(page.getByText("Your notes are not in Obsidian yet")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search your notes" }).fill("turnstile");
    await expect(page.getByRole("status")).toHaveText("Found in 1 note.");
    await page.getByRole("link", { name: "Queue rules" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Queue rules");
    await expect(page.getByText("[[Other]] <script>")).toBeVisible();
    await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
    expect(await page.evaluate(() => "broken" in window)).toBe(false);
    await expectAxe(page);
    await page.goBack();
    await page.getByRole("searchbox").fill("");
    await shoot(page, "notes-with-own-files");
    await page.getByRole("link", { name: "یادداشت من" }).click();
    await expect(page.getByText("صف یعنی")).toBeVisible();
    await page.setViewportSize(phone);
    expect(await fits(page)).toBe(true);
    await shoot(page, "own-file-phone");
    expect((await page.goto("/notes/mine/nothing.md"))?.status()).toBe(404);
    expect((await page.goto("/notes/mine/%2e%2e%2f%2e%2e%2fRoadmaps%2fx.yaml"))?.status()).toBe(404);
  });
});

test("words that a reload brought back show on the sheet once they are saved, and so do those of another tab", async ({ page, context }) => {
  await start();
  await open(page, sheet);
  await press(page, "Write a note");
  const connect = await cutOff(page);
  await field(page).fill("# Mine\n\nKept **well**");
  await expect(page.getByText("Your notes could not be saved.")).toBeVisible();
  await connect();
  await page.reload();
  await expect(own(page).locator("strong")).toHaveText("well");
  await expect(own(page).getByRole("heading", { level: 3, name: "Mine" })).toBeVisible();
  await expect(own(page).getByRole("button", { name: "Edit" })).toBeVisible();

  const other = await context.newPage();
  await open(other, sheet);
  await press(other, "Edit");
  await field(other).fill("From the **other** tab");
  await expect.poll(savedNotes).toEqual(["From the **other** tab"]);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(own(page).locator("strong")).toHaveText("other");
});

test("words that were not saved are there after the tab was closed", async ({ page, context }) => {
  await start();
  await open(page, sheet);
  await press(page, "Write a note");
  await cutOff(page);
  await field(page).fill("Written and left");
  await page.getByRole("link", { name: "Roadmap" }).click();
  await expect(page).toHaveURL(/roadmap/);
  await page.close({ runBeforeUnload: false });
  const next = await context.newPage();
  await open(next, "/");
  await next.getByRole("link", { name: "See your notes" }).click();
  await expect(own(next)).toContainText("Written and left");
  await expect.poll(savedNotes).toEqual(["Written and left"]);
  await open(next, "/");
  await expect(next.getByText("Notes you have not saved yet")).toHaveCount(0);

  // Too long to be saved at all.
  await open(next, sheet);
  await press(next, "Edit");
  await field(next).fill("x".repeat(50_001));
  await expect(next.getByText("Too long to save")).toBeVisible();
  await next.getByRole("link", { name: "Roadmap" }).click();
  await expect(next).toHaveURL(/roadmap/);
  await next.close({ runBeforeUnload: false });
  const last = await context.newPage();
  await open(last, sheet);
  await expect(last.getByText("Too long to save")).toBeVisible();
  await expect(field(last)).toHaveValue("x".repeat(50_001));
});

test("a login that ran out keeps the words, and a log out leaves none", async ({ page, context }) => {
  await start();
  await open(page, sheet);
  await press(page, "Write a note");
  const cookies = await context.cookies();
  await context.clearCookies();
  await field(page).fill("Not lost");
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  expect(await savedNotes()).toEqual([]);
  await context.addCookies(cookies);
  await open(page, sheet);
  await expect(own(page)).toContainText("Not lost");
  await expect.poll(savedNotes).toEqual(["Not lost"]);

  await press(page, "Edit");
  await field(page).fill("y".repeat(50_001));
  await expect(page.getByText("Too long to save")).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  const ask = page.getByRole("dialog", { name: "Log out?" });
  await expect(ask).toContainText("1 text you typed in is not saved.");
  await ask.getByRole("button", { name: "Log out and delete it" }).click();
  await expect(page).toHaveURL("/login");
  await expect.poll(() => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain("yyy");
});

test("log out asks once when own words and a question are not saved, and Stay keeps them", async ({ page }) => {
  await start();
  await page.setViewportSize(phone);
  await open(page, "/lessons/marking-what-you-read");
  await page.keyboard.press("p");
  await page.keyboard.type("Half a question");
  await page.keyboard.press("Escape");
  await open(page, sheet);
  await press(page, "Write a note");
  await field(page).fill("z".repeat(50_001));
  const logOut = page.getByRole("button", { name: "Log out", exact: true });
  await logOut.click();
  const ask = page.getByRole("dialog", { name: "Log out?" });
  await expect(ask).toContainText("2 texts you typed in are not saved.");
  await expect(ask.getByRole("button", { name: "Stay" })).toBeFocused();
  await expect(ask.getByRole("link", { name: "See your notes" })).toHaveAttribute("href", "/notes/how-queues-work#own-notes");
  await expectAxe(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(500);
  for (const [name, size] of Object.entries({ phone, wide })) {
    await page.setViewportSize(size);
    if (shots) await page.screenshot({ path: `${shots}/log-out-${name}.png` });
  }
  await page.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(logOut).toBeFocused();
  await logOut.click();
  await ask.getByRole("button", { name: "Stay" }).click();
  await expect(ask).toBeHidden();
  await logOut.click();
  await ask.getByRole("link", { name: "See your words" }).click();
  await expect(page).toHaveURL("/review");
  await expect(ask).toBeHidden();
  await expect(page.getByText("Half a question")).toBeVisible();
  await logOut.click();
  await ask.getByRole("button", { name: "Log out and delete them" }).click();
  await expect(page).toHaveURL("/login");
  await expect.poll(() => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/zzz|Half a question/);
});

test("notes that can still be saved are saved at log out, without a question", async ({ page }) => {
  await start();
  await open(page, sheet);
  await press(page, "Write a note");
  await field(page).fill("Typed a moment ago");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  expect(await savedNotes()).toEqual(["Typed a moment ago"]);
});

test("without JavaScript log out works", async ({ page, browser, context, baseURL }) => {
  await open(page, "/");
  const plain = await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState(), ...(baseURL && { baseURL }) });
  const other = await plain.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Log out" }).click();
  await expect(other).toHaveURL("/login");
  await plain.close();
});

test("two tabs that were closed with different words lose neither", async ({ page, context }) => {
  await start();
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await open(tab, sheet);
    await press(tab, "Write a note");
  }
  for (const [tab, words] of [[page, "From the first tab"], [other, "From the second tab"]] as const) {
    await loseReplies(tab);
    await field(tab).fill(words);
    await expect(tab.getByText("Your notes could not be saved.")).toBeVisible();
  }
  await page.close({ runBeforeUnload: false });
  await other.close({ runBeforeUnload: false });
  expect(await savedNotes()).toEqual([]);
  const next = await context.newPage();
  await open(next, sheet);
  await expect(next.getByText("You also wrote this earlier, and it was not saved:")).toBeVisible();
  await expectAxe(next);
  await shoot(next, "own-notes-earlier-wide");
  await expect(next.getByRole("button", { name: "Keep only the latest" })).toBeVisible();
  await expect(next.getByRole("button", { name: "Done" })).toHaveCount(0);
  await press(next, "Keep both");
  await expect(field(next)).toBeFocused();
  await expect.poll(savedNotes).toEqual(["From the second tab\n\nFrom the first tab"]);
  await open(next, sheet);
  await expect(own(next)).toContainText("From the first tab");
  await expect(next.getByText("You also wrote this earlier")).toHaveCount(0);
});

for (const arrives of ["first", "second"] as const) {
  test(`two tabs that were closed with different words lose neither when the save of the ${arrives} one did arrive`, async ({ page, context }) => {
    await start();
    const other = await context.newPage();
    for (const tab of [page, other]) {
      await open(tab, sheet);
      await press(tab, "Write a note");
    }
    for (const [tab, name] of [[page, "first"], [other, "second"]] as const) {
      await loseReplies(tab, { arrives: name === arrives });
      await field(tab).fill(`From the ${name} tab`);
      await expect(tab.getByText("Your notes could not be saved.")).toBeVisible();
    }
    await page.close({ runBeforeUnload: false });
    await other.close({ runBeforeUnload: false });
    const waiting = arrives === "first" ? "second" : "first";
    expect(await savedNotes()).toEqual([`From the ${arrives} tab`]);
    const next = await context.newPage();
    await open(next, sheet);
    await expect(next.getByText("These notes were also changed in another tab or on another device:")).toBeVisible();
    await expect(field(next)).toHaveValue(`From the ${waiting} tab`);
    await expect(next.getByLabel("The other notes")).toHaveText(`From the ${arrives} tab`);
    await press(next, "Keep both");
    await expect.poll(savedNotes).toEqual([`From the ${waiting} tab\n\nFrom the ${arrives} tab`]);
    // The draft of the one that arrived asks no second question, now or later.
    await expect(next.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(next.getByRole("button", { name: "Keep both" })).toHaveCount(0);
    await open(next, sheet);
    await expect(own(next)).toContainText(`From the ${arrives} tab`);
    await expect(next.getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(next.getByRole("button", { name: "Keep both" })).toHaveCount(0);
  });
}

test("the lesson has the words that were just written on the sheet, and knows them as the learner's own", async ({ page }) => {
  await start();
  await open(page, sheet);
  await press(page, "Write a note");
  // The lesson is read before the save, and arrives after it.
  const { promise: read, resolve: isRead } = Promise.withResolvers<undefined>();
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") { await route.fallback(); return; }
    await Promise.race([read, new Promise((resolve) => setTimeout(resolve, 1500))]);
    await route.continue();
  });
  await page.route("**/lessons/how-queues-work**", async (route) => {
    const response = await route.fetch();
    isRead(undefined);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.fulfill({ response });
  }, { times: 1 });
  await field(page).fill("Just written");
  await page.getByRole("link", { name: "Open the lesson" }).click();
  await expect(page).toHaveURL(/\/lessons\//);
  await goToStep(page, 4);
  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(field(page)).toHaveValue("Just written");
  await field(page).fill("Just written, and more");
  await expect.poll(savedNotes).toEqual(["Just written, and more"]);
  await expect(page.getByText("These notes were also changed")).toHaveCount(0);
});

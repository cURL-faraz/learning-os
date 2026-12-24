import { AxeBuilder } from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { databaseQuery, expect, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/marking-what-you-read";
const shots = process.env["SHOTS"];
const phone = { width: 375, height: 812 };
const wide = { width: 1280, height: 800 };
const long = "If every line looks new on the first page, how do I tell the one that matters from the ones that only look as if they did?";

const box = (page: Page) => page.getByRole("dialog");
const field = (page: Page) => box(page).getByRole("textbox", { name: "Your question" });
const press = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true }).click();
const asked = (page: Page) => page.locator("[data-questions]");
const saved = () => databaseQuery("select question, quote, step_title, own_answer from parked_question order by created_at");
const shoot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
};
const open = async (page: Page, address = lesson) => {
  await page.goto(address);
  await page.waitForLoadState("networkidle");
};
const select = (page: Page, words: string) =>
  page.evaluate((words) => {
    const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = (walker.currentNode as Text).data.indexOf(words);
      if (at < 0) continue;
      window.getSelection()?.setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + words.length);
      return;
    }
    throw new Error(`"${words}" is not on the page.`);
  }, words);
/** Where the learner is: the address, the scroll place and every line of the text. */
const whereabouts = (page: Page) =>
  page.evaluate(() => [
    location.href,
    window.scrollY,
    ...[...document.querySelectorAll("main h2, main [data-from]")].map((element) => Math.round(element.getBoundingClientRect().top * 10) / 10),
  ]);
const park = async (page: Page, words: string, question: string) => {
  await select(page, words);
  await page.keyboard.press("p");
  await field(page).fill(question);
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveCount(0);
};
/** Stands in for Telegram: nothing leaves this machine. */
async function catchChat(context: BrowserContext) {
  const requests: { url: string; referrer: string | undefined }[] = [];
  await context.route("https://t.me/**", async (route) => {
    requests.push({ url: route.request().url(), referrer: route.request().headers()["referer"] });
    await route.fulfill({ contentType: "text/html", body: "<title>Chat</title>" });
  });
  return requests;
}

test("p parks a question about the selected text, and the learner is where they were", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page);
  await page.mouse.wheel(0, 180);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const before = await whereabouts(page);
  await select(page, "read the whole paragraph first");
  await page.keyboard.press("p");
  await expect(field(page)).toBeFocused();
  // The key itself is not typed in, and letters in the field are only letters.
  await expect(field(page)).toHaveValue("");
  await page.keyboard.type("Stop, or keep on?");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText("Question parked.")).toBeVisible();
  expect(await whereabouts(page)).toEqual(before);
  await expect(page.locator("[data-from]", { hasText: "A better habit" })).toBeFocused();
  expect(await saved()).toEqual([{ question: "Stop, or keep on?", quote: "read the whole paragraph first", step_title: await page.locator("main h2").first().textContent(), own_answer: null }]);

  // Beside its paragraph, also after a reload, and in the marks of the lesson.
  await page.reload();
  await expect(page.locator("[data-from]", { hasText: "A better habit" }).locator("[data-questions]")).toBeVisible();
  await page.getByRole("navigation", { name: "Marks" }).getByRole("button", { name: "Question, step 1: Stop, or keep on?" }).click();
  await expect(box(page)).toContainText("Stop, or keep on?");
  await press(page, "Close");
  await asked(page).click();
  await press(page, "Mark this paragraph");
  await expect(box(page).getByRole("button", { name: "I stopped here" })).toBeVisible();
});

test("without a selection it is about the step, and Escape leaves with nothing changed", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  const rail = page.getByRole("button", { name: /^Step 1 of/ });
  await rail.focus();
  const before = await whereabouts(page);
  await page.keyboard.press("p");
  await expect(box(page)).toContainText("About this step");
  await page.keyboard.type("Half a quest");
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(rail).toBeFocused();
  expect(await whereabouts(page)).toEqual(before);
  expect(await saved()).toEqual([]);
  // What was typed in is still there.
  await page.getByRole("button", { name: "Park a question" }).click();
  await expect(field(page)).toHaveValue("Half a quest");
  await page.keyboard.type("ion");
  await press(page, "Park it");
  await expect(page.getByRole("region", { name: "Questions about this step" })).toContainText("Half a question");
  expect(await saved()).toMatchObject([{ question: "Half a question", quote: "" }]);
});

test("the key is only a letter in code and answers, and does what it should on a Persian keyboard", async ({ page }) => {
  await open(page, "/lessons/how-queues-work?step=4");
  await page.locator(".cm-content").click();
  await page.keyboard.press("p");
  await expect(box(page)).toHaveCount(0);
  await open(page);
  await page.evaluate(() => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ح", code: "KeyP", bubbles: true })); });
  await expect(field(page)).toBeFocused();
});

test("a highlight that is Confusing offers to park a question about it", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "Every line looks new");
  await press(page, "Confusing");
  await page.locator("[data-bar]").getByRole("button", { name: "Park a question" }).first().click();
  await expect(box(page)).toContainText("Every line looks new");
  await page.keyboard.type("Why all?");
  await page.keyboard.press("Enter");
  await expect.poll(saved).toMatchObject([{ question: "Why all?", quote: "Every line looks new" }]);
});

test("when saving fails the words stay, and leaving the lesson still saves them", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await field(page).fill(long);
  await page.context().setOffline(true);
  await page.keyboard.press("Enter");
  await expect(box(page).getByRole("alert")).toContainText("Your words are still here.");
  await shoot(page, "wide-failed");
  await page.mouse.click(5, 400);
  await page.keyboard.press("Tab");
  await expect(field(page)).toHaveValue(long);
  await page.context().setOffline(false);
  await press(page, "Try again");
  await expect(box(page)).toHaveCount(0);
  expect(await saved()).toMatchObject([{ question: long }]);

  await page.keyboard.press("p");
  await page.keyboard.type("Typed and not parked");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(saved).toMatchObject([{ question: long }, { question: "Typed and not parked" }]);
});

test("a changed lesson opens again only after the question in the field is saved", async ({ page, context }) => {
  test.slow();
  const other = await context.newPage();
  const file = (steps: string) => ({
    "Lessons/sample-parked/lesson.md": `---\nid: sample-parked\ntitle: A sample\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n${steps}`,
  });
  const steps = "## First\n\nSome words to keep.\n\n## Last\n\nMore words.\n";
  await withVaultFiles(other, file(steps), async () => {
    await open(page, "/lessons/sample-parked");
    await withVaultFiles(other, file(steps.replace("## Last", "## Renamed")), async () => {
      const again = page.getByRole("button", { name: "Open it again" });
      await page.getByRole("button", { name: "Next step" }).click();
      await expect(again).toBeVisible();
      await page.keyboard.press("p");
      await page.keyboard.type("Still in the field");
      // Blocked: the page stays, with the words in the field.
      await page.route("**/lessons/**", (route) => (route.request().postData()?.includes("Still in the field") ? route.abort() : route.fallback()));
      await again.click();
      await expect(box(page).getByRole("alert")).toContainText("Your words are still here.");
      await expect(field(page)).toHaveValue("Still in the field");
      await page.unroute("**/lessons/**");
      await again.click();
      await expect(again).toBeHidden();
      expect(await saved()).toMatchObject([{ question: "Still in the field", step_title: "Last" }]);
      // Its step has another name now, so it is listed as changed, and nothing is guessed.
      await expect(page.getByRole("navigation", { name: "Marks" }).getByRole("button", { name: "Question, its text has changed: Still in the field" })).toBeVisible();
    });
  });
});

test("Ask saves first, then opens the chat with everything typed in and no referrer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const requests = await catchChat(context);
  await page.setViewportSize(wide);
  await open(page, `${lesson}?step=4`);
  await select(page, "صف یعنی");
  await page.keyboard.press("p");
  await field(page).fill("@صف چیست؟\nخط دوم");
  const [chat] = await Promise.all([context.waitForEvent("page"), press(page, "Ask on Telegram")]);
  await chat.waitForLoadState();
  const [{ ref } = {}] = (await databaseQuery("select ref from parked_question")) as { ref?: string }[];
  const text = new URL(chat.url()).searchParams.get("text") ?? "";
  expect(chat.url()).toMatch(/^https:\/\/t\.me\/sample_answers_bot\?text=/);
  expect(text.startsWith(" @صف چیست؟\nخط دوم\n\n“صف یعنی”\n\nLesson: ")).toBe(true);
  expect(text).toContain("(marking-what-you-read)\nStep 4: همین کار");
  expect(text.endsWith(`ref: ${ref ?? "none"}`)).toBe(true);
  expect(requests).toEqual([{ url: chat.url(), referrer: undefined }]);
  expect(await chat.evaluate(() => ({ hasOpener: window.opener !== null, referrer: document.referrer }))).toEqual({ hasOpener: false, referrer: "" });
  await chat.close();

  await expect(box(page)).toContainText("Not sent yet.");
  await expect(box(page)).toContainText("Press Send there yourself.");
  await shoot(page, "wide-asked");
  await press(page, "Copy the question");
  await expect(box(page).getByRole("status")).toHaveText("Copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-from]", { hasText: "صف یعنی" })).toBeFocused();
});

/** An answer as the sync will save it. */
const answerFirst = () =>
  databaseQuery(`update parked_question set answered_at = now(), answer = 'Look for the line you could **not** leave out.

- Take it away and read on.
- If nothing is missing, it was only new.

\`\`\`python
marks = [line for line in page if is_needed(line)]
\`\`\`

<img src=x onerror=alert(1)> [press](javascript:alert(1))', sources = '["The Sample Handbook", "https://example.com/handbook"]'
    where id = (select id from parked_question order by created_at limit 1)`);

for (const [size, viewport] of Object.entries({ phone, wide })) {
  test(`questions and answers beside the text and on Review pass axe in both themes: ${size}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const check = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      if (size === "phone") {
        const small = await page.locator("main button:visible, [popover] button:visible, [popover] a:visible").evaluateAll((all) =>
          all.flatMap((element) => {
            const { width, height, left, right } = element.getBoundingClientRect();
            return width >= 44 && height >= 44 && left >= 0 && right <= 375 ? [] : [`${element.outerHTML.slice(0, 90)} ${width}x${height} ${left}-${right}`];
          }),
        );
        expect(small).toEqual([]);
      }
      await shoot(page, `${size}-${name}`);
    };
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await databaseQuery("delete from parked_question");
      await open(page, `${lesson}?step=1`);
      await select(page, "Every line looks new");
      await page.keyboard.press("p");
      await field(page).fill(long);
      await check(`${colorScheme}-field`);
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveCount(0);
      await park(page, "read the whole", "Is once enough?");
      await page.locator("main h2").first().click();
      await page.keyboard.press("p");
      await page.keyboard.type("Does this work for papers too?");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("region", { name: "Questions about this step" })).toBeVisible();
      await answerFirst();
      await open(page, `${lesson}?step=1`);
      await check(`${colorScheme}-lesson`);
      await asked(page).first().click();
      await expect(box(page)).toContainText("Look for the line you could not leave out.");
      await expect(box(page).locator("img, script")).toHaveCount(0);
      await expect(box(page).locator("a")).toHaveText(["https://example.com/handbook"]);
      await check(`${colorScheme}-answer`);
      await open(page, "/review");
      await expect(page.getByText("2 open questions.")).toBeVisible();
      await check(`${colorScheme}-review`);
      if (shots) await page.screenshot({ path: `${shots}/${size}-${colorScheme}-review-full.png`, fullPage: true });
    }
  });
}

test("on Review an open question is edited, answered in own words and removed", async ({ page }) => {
  await open(page);
  await park(page, "Every line looks new", "Frist one");
  await park(page, "read the whole", "Second one");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByText("2 parked questions")).toBeVisible();
  await page.getByRole("link", { name: "Go to Review" }).click();
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(2);
  const [first, second] = [cards.nth(0), cards.nth(1)];
  await first.getByRole("button", { name: "Edit" }).click();
  await first.getByRole("textbox").fill("First one");
  await page.keyboard.press("Enter");
  await expect(first).toContainText("First one");
  await first.getByRole("button", { name: "Answer it myself" }).click();
  await page.keyboard.type("Because\n<b>I</b> say so");
  await first.getByRole("button", { name: "Save answer" }).click();
  await expect(first).toContainText("<b>I</b> say so");
  await expect(page.getByText("1 open question.")).toBeVisible();
  await second.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(cards).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Answered" })).toBeVisible();
  expect(await saved()).toMatchObject([{ question: "First one", own_answer: "Because\n<b>I</b> say so" }]);
  await page.getByRole("link", { name: /^Open step 1/ }).click();
  await expect(page).toHaveURL(/step=1/);
  await expect(asked(page)).toHaveCount(1);
});

test.describe("on a touch screen", () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test("a selection is parked with taps, the field stands at the top, and the list leads back to it", async ({ page }) => {
    await open(page);
    await select(page, "Every line looks new");
    await box(page).getByRole("button", { name: "Park a question" }).tap();
    await expect(field(page)).toBeFocused();
    expect((await box(page).boundingBox())?.y).toBeLessThan(20);
    await field(page).fill("Tapped");
    await box(page).getByRole("button", { name: "Park it" }).tap();
    await expect(box(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Next step" }).tap();
    await page.getByRole("button", { name: /^Marks/ }).tap();
    await page.locator("#marks-list").getByRole("button", { name: /Tapped/ }).tap();
    await expect(box(page)).toContainText("Tapped");
    await expect(page.getByText("Step 1 of")).toBeVisible();
    await shoot(page, "touch-card");
  });
});

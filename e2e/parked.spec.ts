import { AxeBuilder } from "@axe-core/playwright";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { databaseQuery, expect, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/marking-what-you-read";
const shots = process.env["SHOTS"];
const phone = { width: 375, height: 812 };
const wide = { width: 1280, height: 800 };
const long = "If every line looks new on the first page, how do I tell the one that matters from the ones that only look as if they did?";

const box = (page: Page) => page.getByRole("dialog");
const field = (page: Page) => box(page).getByRole("textbox", { name: "Your question" });
const press = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true }).click();
const map = (page: Page) => page.getByRole("navigation", { name: "Marks" });
/** The words this browser keeps. */
const kept = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage).flatMap(([key, value]) => (key.startsWith("parked-draft:") ? (JSON.parse(String(value)) as { words: string }).words : [])),
  );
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
  // A choice to tick takes no letters.
  await open(page, "/lessons/how-queues-work?step=5");
  await page.getByRole("radio", { name: "The one who came last" }).check();
  await page.keyboard.press("p");
  await expect(field(page)).toBeFocused();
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

test("while the message about a Confusing highlight shows, p asks about that text", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "Every line looks new");
  await press(page, "Confusing");
  const bar = page.locator("[data-bar]");
  await expect(bar.getByText("Marked as Confusing.")).toBeVisible();
  await page.keyboard.press("p");
  await expect(box(page).locator("blockquote")).toHaveText("Every line looks new");
  await expect(bar.getByText("Marked as Confusing.")).toHaveCount(0);
  await page.keyboard.press("Escape");
  // What the learner selects after it goes first.
  await select(page, "every line looks important");
  await press(page, "Confusing");
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await expect(box(page).locator("blockquote")).toHaveText("Every line looks new");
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
  await page.goBack();
  await map(page).getByRole("button", { name: "Question, not parked yet, step 1: Typed and not parked" }).click();
  await expect(field(page)).toHaveValue("Typed and not parked");
  await press(page, "Park it");
  await expect.poll(saved).toMatchObject([{ question: long }, { question: "Typed and not parked" }]);
  await expect(map(page).getByRole("button", { name: /not parked yet/ })).toHaveCount(0);
  expect(await kept(page)).toEqual([]);
});

test("words that are too long to save survive leaving and a reload", async ({ page }) => {
  await open(page);
  await page.keyboard.press("p");
  await field(page).fill("x".repeat(1001));
  await expect(box(page).getByRole("alert")).toHaveText("Too long: 1,001 of 1,000 characters.");
  await page.reload();
  // A slow machine may not listen for the key yet right after a reload.
  await expect(async () => {
    await page.keyboard.press("p");
    await expect(field(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(field(page)).toHaveValue("x".repeat(1001));
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/review");
  await expect(page.getByRole("list", { name: "Not saved yet" })).toContainText("What stays with you when you read");
  await page.getByRole("button", { name: "Discard these words" }).click();
  await expect(page.getByRole("heading", { name: "Nothing to review" })).toBeVisible();
  expect(await kept(page)).toEqual([]);
});

test("an answer and a new wording stay however their box closes", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await park(page, "Every line looks new", "First one");
  await park(page, "read the whole", "Second one");
  const marker = asked(page).first();
  const answer = box(page).getByRole("textbox", { name: "Your answer" });
  await marker.click();
  await press(page, "Answer it myself");
  await page.keyboard.type("A");
  const leave = {
    later: async () => {
      await press(page, "Later");
      await press(page, "Close");
    },
    escape: () => page.keyboard.press("Escape"),
    marker: () => marker.click(),
    "another question": () => asked(page).nth(1).click(),
    p: async () => {
      await page.locator("main h2").first().click();
      await page.keyboard.press("p");
      await expect(field(page)).toBeFocused();
      await page.keyboard.press("Escape");
    },
    "mark this paragraph": () => press(page, "Mark this paragraph"),
    next: async () => {
      await page.getByRole("button", { name: "Next step" }).click();
      await page.locator("[data-bar]").getByRole("button", { name: "Previous" }).click();
    },
    reload: () => page.reload(),
  };
  let words = "A";
  for (const [way, go] of Object.entries(leave)) {
    await test.step(way, async () => {
      await go();
      if (way === "escape") await page.keyboard.press("Escape");
      if (way === "another question") await press(page, "Close");
      if (way === "mark this paragraph") await page.keyboard.press("Escape");
      await expect(box(page)).toHaveCount(0);
      await marker.click();
      await expect(answer).toHaveValue(words);
      words += "b";
      await answer.fill(words);
    });
  }
  await press(page, "Save answer");
  await expect(answer).toHaveCount(0);
  await expect(box(page)).toContainText(words);
  expect(await kept(page)).toEqual([]);

  // The same for a new wording, and it is gone once the learner says so.
  await press(page, "Close");
  await asked(page).nth(1).click();
  await press(page, "Edit");
  await field(page).fill("Second one, better");
  await leave.later();
  await asked(page).nth(1).click();
  await expect(field(page)).toHaveValue("Second one, better");
  await press(page, "Discard");
  await expect(box(page)).toContainText("Second one");
  await press(page, "Edit");
  await expect(field(page)).toHaveValue("Second one");
  expect(await kept(page)).toEqual([]);
});

test("words for one paragraph stay when a question is parked at another", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await page.keyboard.type("About the first");
  await page.getByRole("button", { name: "Mark the paragraph “A better habit" }).click();
  await page.getByRole("dialog", { name: "Mark this paragraph" }).getByRole("button", { name: "Park a question" }).click();
  await expect(field(page)).toHaveValue("");
  await page.keyboard.type("About the second");
  await page.keyboard.press("Enter");
  await expect.poll(saved).toMatchObject([{ question: "About the second" }]);
  await expect(box(page)).toHaveCount(0);
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await expect(field(page)).toHaveValue("About the first");
  // Log out leaves nothing private in the browser.
  await page.keyboard.press("Escape");
  expect(await kept(page)).toHaveLength(1);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log out and delete it" }).click();
  await expect(page).toHaveURL(/login/);
  expect(await kept(page)).toEqual([]);
});

test("two tabs: neither an answer nor a wording is overwritten unseen", async ({ page, context }) => {
  await open(page);
  await park(page, "Every line looks new", "Which one?");
  await page.goto("/review");
  const other = await context.newPage();
  await other.goto("/review");
  const start = async (tab: Page, button: string, words: string) => {
    await tab.getByRole("button", { name: button }).click();
    await tab.getByRole("article").getByRole("textbox").fill(words);
  };
  await start(page, "Edit", "Wording of tab one");
  await start(other, "Edit", "Wording of tab two");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect(other.getByRole("alert").filter({ hasText: "This was changed on another screen." })).toBeVisible();
  await expect(other.getByRole("article")).toContainText("Wording of tab one");
  await expect(other.getByRole("textbox")).toHaveValue("Wording of tab two");
  expect(await saved()).toMatchObject([{ question: "Wording of tab one" }]);
  await other.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(saved).toMatchObject([{ question: "Wording of tab two" }]);

  await start(page, "Answer it myself", "Answer of tab one");
  await start(other, "Answer it myself", "Answer of tab two");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect.poll(saved).toMatchObject([{ own_answer: "Answer of tab one" }]);
  await other.getByRole("button", { name: "Save answer" }).click();
  await expect(other.getByRole("article")).toContainText("Answer of tab one");
  await expect(other.getByRole("textbox")).toHaveValue("Answer of tab two");
  expect(await saved()).toMatchObject([{ own_answer: "Answer of tab one" }]);
  expect(await kept(other)).toEqual(["Answer of tab two"]);
});

test("on Review a removed question does not come back when another one is saved meanwhile", async ({ page }) => {
  await open(page);
  await park(page, "Every line looks new", "First one");
  await park(page, "read the whole", "Second one");
  await page.goto("/review");
  const cards = page.getByRole("article");
  await cards.nth(1).getByRole("button", { name: "Answer it myself" }).click();
  await page.keyboard.type("So");
  await cards.nth(0).getByRole("button", { name: "Remove" }).click();
  // Actions of one page go to the server one after the other: both are on their way at once.
  await page.route("**/review", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fallback();
  });
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(cards).toHaveCount(1);
  await expect.poll(saved).toMatchObject([{ question: "Second one", own_answer: "So" }]);
  await expect(page.getByRole("button", { name: "Change my answer" })).toBeVisible();
  await expect(cards).toHaveCount(1);
  await expect(page.getByText("First one")).toHaveCount(0);
});

test("a changed lesson opens again with the words from the field kept", async ({ page, context }) => {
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
      await again.click();
      await expect(again).toBeHidden();
      // Its step has another name now, so it is listed as changed, and nothing is guessed.
      await map(page).getByRole("button", { name: "Question, not parked yet, its text has changed: Still in the field" }).click();
      await expect(field(page)).toHaveValue("Still in the field");
      await press(page, "Park it");
      await expect.poll(saved).toMatchObject([{ question: "Still in the field", step_title: "Last" }]);
      await expect(map(page).getByRole("button", { name: "Question, its text has changed: Still in the field" })).toBeVisible();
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
  await expect(box(page)).toContainText("Press Send in Telegram yourself.");
  await expect(box(page).getByRole("button")).toHaveText(["Copy the question", "Close"]);
  await shoot(page, "wide-asked");
  await press(page, "Copy the question");
  await expect(box(page).getByRole("status")).toHaveText("Copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-from]", { hasText: "صف یعنی" })).toBeFocused();
});

test("a field that opened with kept words stays open when it is emptied", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await park(page, "Every line looks new", "Which one?");
  const retype = async (text: Locator, words: string) => {
    await expect(text).not.toHaveValue("");
    await text.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await page.keyboard.type(words);
    await expect(text).toHaveValue(words);
    await expect(text).toBeFocused();
  };
  const answer = page.getByRole("textbox", { name: "Your answer" });
  await asked(page).click();
  await press(page, "Answer it myself");
  await page.keyboard.type("Half");
  await page.reload();
  await asked(page).click();
  await retype(answer, "maybe paper tokens");
  await page.goto("/review");
  await retype(answer, "perhaps paper tokens");
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.keyboard.type(" Really");
  await page.reload();
  await retype(page.getByRole("textbox", { name: "Your question" }), "probably this one");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(saved).toMatchObject([{ question: "probably this one" }]);
  expect(await kept(page)).toEqual([]);
});

/** The server gets what has these words and saves it, but the page never hears of it. */
const loseReply = (page: Page, words: string) =>
  page.route("**/lessons/**", async (route) => {
    if (!route.request().postData()?.includes(words)) return route.fallback();
    await route.fetch();
    await route.abort();
  });

test("a question whose reply got lost is parked once, also after a reload", async ({ page }) => {
  await open(page);
  await loseReply(page, "Is it there");
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await page.keyboard.type("Is it there");
  await page.keyboard.press("Enter");
  await expect(box(page).getByRole("alert")).toContainText("Your words are still here.");
  expect(await saved()).toMatchObject([{ question: "Is it there" }]);
  await page.unroute("**/lessons/**");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await select(page, "Every line looks new");
  await page.keyboard.press("p");
  await expect(field(page)).toHaveValue("Is it there");
  await page.keyboard.type(" now?");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveCount(0);
  expect(await saved()).toMatchObject([{ question: "Is it there now?" }]);
  await expect(asked(page)).toHaveCount(1);
});

test("two tabs with the same words park one question, and other words stay a question of their own", async ({ page, context }) => {
  await open(page);
  await page.keyboard.press("p");
  await page.keyboard.type("Same words");
  const other = await context.newPage();
  await open(other);
  await other.keyboard.press("p");
  await expect(field(other)).toHaveValue("Same words");
  for (const tab of [page, other]) {
    await press(tab, "Park it");
    await expect(box(tab)).toHaveCount(0);
  }
  expect(await saved()).toMatchObject([{ question: "Same words" }]);

  await page.keyboard.press("p");
  await page.keyboard.type("Begun here");
  await open(other);
  await other.keyboard.press("p");
  await expect(field(other)).toHaveValue("Begun here");
  await other.keyboard.type(", ended there");
  for (const tab of [page, other]) {
    await press(tab, "Park it");
    await expect(box(tab)).toHaveCount(0);
  }
  expect(await saved()).toMatchObject([{ question: "Same words" }, { question: "Begun here" }, { question: "Begun here, ended there" }]);
});

test("a log out that fails keeps the words, and one that works leaves none, whatever other tabs do", async ({ page, context }) => {
  await open(page);
  await page.keyboard.press("p");
  await page.keyboard.type("Still mine");
  await page.keyboard.press("Escape");
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  const failed = page.waitForEvent("requestfailed");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log out and delete it" }).click();
  await failed;
  expect(await kept(page)).toEqual(["Still mine"]);
  await page.unroute("**/*");

  const other = await context.newPage();
  await open(other);
  await other.keyboard.press("p");
  await expect(field(other)).toHaveValue("Still mine");
  await open(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByRole("button", { name: "Log out and delete it" }).click();
  await expect(page).toHaveURL("/login");
  await expect.poll(() => kept(page)).toEqual([]);
  await field(other).focus();
  await other.keyboard.type("!");
  await expect(field(other)).toHaveValue("Still mine!");
  expect(await kept(other)).toEqual([]);
  const everything = () => other.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(await everything()).not.toContain("Still mine");
});

test("a login that only ran out keeps the words", async ({ page, context }) => {
  await open(page);
  await page.keyboard.press("p");
  await page.keyboard.type("Not lost");
  await context.clearCookies();
  await page.goto("/review");
  await expect(page).toHaveURL("/login");
  await page.waitForLoadState("networkidle");
  expect(await kept(page)).toEqual(["Not lost"]);
});

test("Later says where the words went", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await page.keyboard.press("p");
  await page.keyboard.type("Half a question");
  await press(page, "Later");
  await expect(page.getByText("Kept in this lesson’s marks.")).toBeVisible();
  await shoot(page, "wide-later");
  await map(page).getByRole("button", { name: /not parked yet/ }).click();
  await press(page, "Park it");
  await page.getByRole("button", { name: /^Question about this step/ }).click();
  await press(page, "Answer it myself");
  // One way out keeps the words, not two side by side.
  await expect(box(page).getByRole("button", { name: "Close" })).toBeHidden();
  await page.keyboard.type("Half an answer");
  await shoot(page, "wide-answering");
  await press(page, "Later");
  await expect(box(page).getByRole("button", { name: "Close" })).toBeVisible();
  await press(page, "Edit");
  await page.keyboard.type(" more");
  await press(page, "Later");
  await expect(box(page).getByRole("button", { name: "Go on with your edit" })).toBeVisible();
  await shoot(page, "wide-kept");
  await press(page, "Go on with your answer");
  await expect(box(page).getByRole("textbox", { name: "Your answer" })).toHaveValue("Half an answer");
  await expect(box(page).getByRole("textbox", { name: "Your answer" })).toBeFocused();
});

test("words that are not parked yet are found from Today, and Review names them for what they are", async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page);
  await page.keyboard.press("p");
  await page.keyboard.type("Only typed");
  await page.keyboard.press("Escape");
  await page.goto("/");
  await expect(page.getByText("Words you have not saved yet")).toBeVisible();
  await shoot(page, "phone-today-kept");
  await page.getByRole("link", { name: "Go to Review" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Review");
  await expect(page.getByRole("heading", { name: "Words you have not saved yet" })).toBeVisible();
  await expect(page.getByText("None of them is open")).toHaveCount(0);
  await expect(page.getByText("Nothing to review")).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await shoot(page, "phone-review-kept");
  await page.getByRole("link", { name: "Open the lesson" }).click();
  await page.getByRole("button", { name: /^Marks/ }).click();
  await page.locator("#marks-list").getByRole("button", { name: /Only typed/ }).click();
  await expect(field(page)).toHaveValue("Only typed");
  await press(page, "Discard");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "Go to Review" })).toHaveCount(0);
});

test("a save that fails after the learner left the field says so", async ({ page }) => {
  await page.setViewportSize(wide);
  await open(page);
  await park(page, "Every line looks new", "Which one?");
  /** Fails once the learner is somewhere else. */
  const failLate = (words: string) =>
    page.route("**/*", async (route) => {
      if (!route.request().postData()?.includes(words)) return route.fallback();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.abort();
    });
  await failLate("Too late");
  await page.locator("main h2").first().click();
  await page.keyboard.press("p");
  await page.keyboard.type("Too late to park");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByText("Your question could not be saved. Its words are kept in this lesson’s marks.")).toBeVisible();
  await shoot(page, "wide-failed-late");

  await page.locator("[data-bar]").getByRole("button", { name: "Previous" }).click();
  await asked(page).click();
  await press(page, "Answer it myself");
  await page.keyboard.type("Too late to answer");
  await press(page, "Save answer");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(page.getByText("Your answer could not be saved. Its words are kept with the question.")).toBeVisible();

  await page.goto("/review");
  await page.getByRole("button", { name: "Save answer" }).click();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("article").getByRole("alert")).toHaveText("Your answer could not be saved. Its words are kept with the question.");
  expect((await kept(page)).sort()).toEqual(["Too late to answer", "Too late to park"]);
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

  test("after Ask only what matters now shows, and a shortened question says so", async ({ page, context }) => {
    await catchChat(context);
    await open(page);
    await select(page, "Every line looks new");
    await box(page).getByRole("button", { name: "Park a question" }).tap();
    await field(page).fill("چرا این‌طور است؟ ".repeat(50).trim());
    const [chat] = await Promise.all([context.waitForEvent("page"), box(page).getByRole("button", { name: "Ask on Telegram" }).tap()]);
    await chat.close();
    await expect(box(page)).toContainText("Shortened.");
    await expect(box(page).getByRole("button")).toHaveText(["Copy the question", "Close"]);
    await shoot(page, "touch-asked");
    expect((await box(page).boundingBox())?.height).toBeLessThan(400);
    await box(page).getByRole("button", { name: "Close" }).tap();
    await asked(page).tap();
    await expect(box(page).getByRole("button", { name: "Answer it myself" })).toBeVisible();
  });

  test("after Later the message shows, and the menu does not come over it", async ({ page }) => {
    await open(page);
    await select(page, "Every line looks new");
    await box(page).getByRole("button", { name: "Park a question" }).tap();
    await field(page).fill("Later then");
    await box(page).getByRole("button", { name: "Later" }).tap();
    const said = page.getByText("Kept in this lesson’s marks.");
    await expect(said).toBeVisible();
    // Longer than the menu waits for a selection to settle.
    await page.waitForTimeout(600);
    await expect(box(page)).toHaveCount(0);
    await expect(said).toBeVisible();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Every line looks new");
    await shoot(page, "touch-later");
    // Another selection gets its menu, and so does the same one made anew.
    await select(page, "every line looks important");
    await expect(box(page)).toBeVisible();
    await select(page, "Every line looks new");
    await expect(box(page)).toBeVisible();
  });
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

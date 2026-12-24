import { AxeBuilder } from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, goToStep, learnerTest } from "./support/test";

const url = (text = "unbelievable") => `/examples/scenes?${new URLSearchParams({ text }).toString()}`;
const exampleOf = (type: string, props: object) => `/examples/scenes?${new URLSearchParams({ type, props: JSON.stringify(props) }).toString()}`;
const urlOf = (props: object) => exampleOf("tokenizer", props);
const spaces = "/lessons/playing-with-spaces";
const field = (page: Page) => page.getByRole("textbox", { name: "Change this text" });
const tokens = (page: Page) => page.getByRole("list", { name: "Tokens" }).getByRole("button");
/** The count that is there to see, not its copy for screen readers. */
const total = (page: Page, text: string) =>
  expect(page.getByText(text, { exact: true }).and(page.locator(":not([role=status])"))).toBeVisible();

/** Scripts of half a megabyte and more. Only the tokenizer's data is that large. */
function largeScripts(page: Page) {
  const found: string[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith(".js")) return;
    void response.body().then(
      (body) => body.length > 500_000 && found.push(response.url()),
      () => undefined,
    );
  });
  return found;
}

learnerTest("typing cuts the text at once, and one space in front changes everything", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost") elsewhere.push(request.url());
  });
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await expect(page.getByText("o200k_base")).toBeVisible();
  await expect(tokens(page)).toHaveText([/un/, /bel/, /ievable/]);
  await expect(tokens(page).first()).toHaveAccessibleName(/^Token 1 ?: “un”, id \d+$/);
  const back = page.getByRole("button", { name: "Back to the start text" });
  await expect(back).toHaveAttribute("aria-disabled", "true");

  await field(page).press("Home");
  await field(page).press("Space");
  await total(page, "1 token, 13 characters");
  await expect(tokens(page)).toHaveAccessibleName(/^Token 1 ?: 1 space, “unbelievable”/);
  await expect(tokens(page).locator("svg")).toHaveCount(1);

  await back.click();
  await expect(field(page)).toHaveValue("unbelievable");
  await total(page, "3 tokens, 12 characters");
  await field(page).fill("");
  await expect(page.getByText("Type something to see its tokens.")).toBeVisible();
  expect(errors).toEqual([]);
  expect(elsewhere).toEqual([]);
});

learnerTest("a token says more when it is tapped", async ({ page }) => {
  await page.goto(url("a 👩‍🚀"));
  await expect(page.getByText(/Tap a token/)).toBeVisible();
  const part = tokens(page).filter({ hasText: /F0/ }).first();
  await part.click();
  await expect(part).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/It holds a space and \d of the 4 bytes of \u2068👩\u2069, so/)).toBeVisible();
  await expect(page.locator("section")).not.toContainText("\ufffd");
  await field(page).press("End");
  await field(page).press("a");
  await expect(page.getByText(/Tap a token/)).toBeVisible();
});

learnerTest("the merges of a piece go forward and back, with the keyboard only", async ({ page }) => {
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await field(page).focus();
  for (let press = 0; press < 5; press++) await page.keyboard.press("Tab");
  const open = page.getByRole("button", { name: "See how it was cut" });
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("0 of 9 merges")).toBeVisible();
  const drawing = page.getByRole("img", { name: /block/ });
  await expect(drawing).toHaveAccessibleName(/^12 blocks: “u”; “n”/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("group", { name: "Drawing" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 of 9 merges")).toBeVisible();
  await expect(page.getByText("Joined: “le” is token 282.")).toBeVisible();
  await expect(drawing).toHaveAccessibleName(/^11 blocks/);
  for (let press = 0; press < 12; press++) await page.keyboard.press("Enter");
  await expect(page.getByText("9 of 9 merges")).toBeVisible();
  await expect(drawing).toHaveAccessibleName("3 blocks: “un”; “bel”; “ievable”");
  await expect(page.getByText("No neighbours can join any more. This piece is now 3 tokens.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next merge" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(page.getByText("8 of 9 merges")).toBeVisible();
});

learnerTest("the last merge counts the tokens of the piece, not of the whole text", async ({ page }) => {
  await page.goto(url("Agents read tokens"));
  await total(page, "3 tokens, 18 characters");
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await expect(page.getByText("Piece: 1 space, “tokens”")).toBeAttached();
  const next = page.getByRole("button", { name: "Next merge" });
  while ((await next.getAttribute("aria-disabled")) !== "true") await next.click();
  await expect(page.getByText("This piece is now 1 token.")).toBeVisible();
});

learnerTest("a piece that is too long asks for a shorter one", async ({ page }) => {
  await page.goto(url("x".repeat(100)));
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await expect(page.getByText("This piece is too long to show step by step. Type a shorter one.")).toBeVisible();
});

learnerTest("a token with a whole character and a part of another says both", async ({ page }) => {
  await page.goto(url("Hello 👋"));
  await tokens(page).nth(1).click();
  await expect(page.getByText(/It holds a space and 3 of the 4 bytes of \u2068👋\u2069, so \u2068👋\u2069 is not whole here\./)).toBeVisible();
});

learnerTest("a half-space has its plain name on the block and in the words about it", async ({ page }) => {
  await page.goto(url("می\u200cخواهم"));
  const halfSpace = tokens(page).nth(1);
  await expect(halfSpace).toContainText("half-space");
  await expect(halfSpace).toHaveAccessibleName(/a half-space \(U\+200C\), id/);
  await halfSpace.click();
  await expect(page.getByText(/A half-space \(U\+200C\) shows nothing on its own\./)).toBeVisible();
  await page.getByRole("button", { name: "See how it was cut" }).click();
  const next = page.getByRole("button", { name: "Next merge" });
  while ((await next.getAttribute("aria-disabled")) !== "true") await next.click();
  await expect(page.getByRole("group", { name: "Drawing" }).locator("svg")).toContainText("U+200C");
});

learnerTest("screen readers hear the count once, after typing stops", async ({ page }) => {
  await page.goto(url());
  const spoken = page.locator("[role=status]").filter({ hasText: "characters" });
  await expect(spoken).toHaveText("3 tokens, 12 characters");
  await spoken.evaluate((status) => {
    const heard: (string | null)[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => heard.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
  });
  await field(page).press("End");
  await field(page).pressSequentially(" things", { delay: 60 });
  await total(page, "4 tokens, 19 characters");
  await expect(spoken).toHaveText("4 tokens, 19 characters");
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual(["4 tokens, 19 characters"]);
});

learnerTest("a key press shows in the field before the tokens are drawn again", async ({ page }) => {
  await page.goto(url("a ".repeat(400)));
  await expect(tokens(page).first()).toBeVisible();
  const [before, during] = await field(page).evaluate(async (element: HTMLTextAreaElement) => {
    const items = () => document.querySelectorAll("ol[aria-label=Tokens] li").length;
    const before = items();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(element, "short");
    element.dispatchEvent(new Event("input", { bubbles: true }));
    // React has answered the key press by now.
    await Promise.resolve();
    return [before, items()];
  });
  expect(before).toBeGreaterThan(300);
  expect(during).toBe(before);
  await expect(tokens(page)).toHaveCount(1);
  await expect(field(page)).toHaveValue("short");
});

learnerTest("without field-sizing the text field still has room for two lines", async ({ page }) => {
  await page.goto(url());
  const lines = await field(page).evaluate((element) => {
    element.style.setProperty("field-sizing", "fixed");
    return element.clientHeight / parseFloat(getComputedStyle(element).lineHeight);
  });
  expect(lines).toBeGreaterThan(2);
});

for (const [text, reducedMotion] of [
  ["internationalization", "no-preference"],
  ["internationalization", "reduce"],
  ["نمی‌خواهیمشان", "reduce"],
] as const) {
  learnerTest(`on a phone each merge of ${text} comes into view, with motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 375, height: 560 });
    await page.goto(url(text));
    await page.getByRole("button", { name: "See how it was cut" }).click();
    const next = page.getByRole("button", { name: "Next merge" });
    const frame = page.getByRole("group", { name: "Drawing" });
    const blocks = async () => ((await frame.getByRole("img").getAttribute("aria-label")) ?? "").replace(/^\d+ blocks?: /, "").split("; ");
    const outside = (index: number) =>
      frame.evaluate((element, index) => {
        const block = element.querySelectorAll("svg > g")[index]?.getBoundingClientRect();
        const { left, right } = element.getBoundingClientRect();
        return block ? Math.max(left - block.left, block.right - right, 0) : Infinity;
      }, index);
    // The page is not at its end, where shorter words below the drawing would move it.
    await next.evaluate((button) => {
      button.scrollIntoView({ block: "end" });
    });
    const pageAt = await page.evaluate(() => [scrollX, scrollY]);
    const places = new Set<number>();
    let before = await blocks();
    while ((await next.getAttribute("aria-disabled")) !== "true") {
      await next.click();
      const after = await blocks();
      const changed = after.findIndex((name, i) => name !== before[i]);
      const joined = changed === -1 ? after.length - 1 : changed;
      // With less motion it is there at once.
      if (reducedMotion === "reduce") expect(await outside(joined)).toBeLessThan(2);
      else await expect.poll(() => outside(joined)).toBeLessThan(2);
      places.add(await frame.evaluate((element) => element.scrollLeft));
      before = after;
    }
    expect(places.size).toBeGreaterThan(1);

    // On the way back, the blocks that came apart are in view.
    const previous = page.getByRole("button", { name: "Previous merge" });
    while ((await previous.getAttribute("aria-disabled")) !== "true") {
      await previous.click();
      const after = await blocks();
      const apart = after.findIndex((name, i) => name !== before[i]);
      await expect.poll(() => outside(apart)).toBeLessThan(2);
      before = after;
    }
    expect(await page.evaluate(() => [scrollX, scrollY])).toEqual(pageAt);
  });
}

learnerTest("the keyboard can pass a long row of tokens in one go", async ({ page }) => {
  await page.goto(url("one two three four five six seven eight nine ten eleven twelve thirteen"));
  await total(page, "13 tokens, 71 characters");
  await field(page).focus();
  for (let press = 0; press < 2; press++) await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip the tokens" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "See how it was cut" })).toBeFocused();
});

learnerTest("the arrow keys are left to the lesson", async ({ page }) => {
  await page.goto(url());
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await page.getByRole("button", { name: "Next merge" }).click();
  await page.evaluate(() => {
    const used: boolean[] = [];
    Object.assign(window, { used });
    window.addEventListener("keydown", (event) => used.push(event.defaultPrevented));
  });
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("1 of 9 merges")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { used: boolean[] }).used)).toEqual([false]);
});

learnerTest("Persian tokens run from right to left, and so do their merges", async ({ page }) => {
  await page.goto(url("سلام دنیا، من یاد می‌گیرم"));
  await expect(tokens(page).nth(1)).toBeVisible();
  const [first, second] = [await tokens(page).nth(0).boundingBox(), await tokens(page).nth(1).boundingBox()];
  expect(first?.x).toBeGreaterThan(second?.x ?? Infinity);
  expect(first?.y).toBe(second?.y);
  expect(await field(page).evaluate((element) => getComputedStyle(element).direction)).toBe("rtl");
  await tokens(page).nth(0).click();
  await page.getByRole("button", { name: "See how it was cut" }).click();
  await expect(page.getByText(/Each byte starts alone/)).toBeVisible();
});

learnerTest("a long text is cut in part, says so, and keeps the page in shape", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(url("Every word counts. ".repeat(20)));
  await expect(tokens(page).first()).toBeVisible();
  const started = Date.now();
  await field(page).fill("Every word counts, and 👋🏽 too. ".repeat(4000));
  await expect(page.getByText(/^This text is long, so only its first \d+ characters are cut here/)).toBeVisible();
  expect(Date.now() - started).toBeLessThan(3000);
  expect((await page.getByRole("list", { name: "Tokens" }).boundingBox())?.height).toBeLessThan(450);
  await field(page).fill("x".repeat(900));
  await expect(page.getByText(/900 characters/).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const text of ["unbelievable", " unbelievable", "سلام دنیا", "https://example.com/a/very/long/address?with=parameters", "-".repeat(300)]) {
  learnerTest(`at 375px nothing scrolls sideways with ${text.slice(0, 24)}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url(text));
    await page.getByRole("button", { name: "See how it was cut" }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

learnerTest("the scene passes axe in both themes, and reduced motion stops the sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(url("Hi 👋🏽\tunbelievable\n"));
    await tokens(page).first().click();
    await page.getByRole("button", { name: "See how it was cut" }).click();
    await page.getByRole("button", { name: "Next merge" }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  const duration = await page.getByRole("group", { name: "Drawing" }).locator("svg > g").first().evaluate((item) => getComputedStyle(item).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});

learnerTest("the tokenizer's data comes only with the scene, and can be asked for again", async ({ page }) => {
  const large = largeScripts(page);
  for (const other of ["/", "/roadmap", "/examples/boards/agent-loop"]) {
    await page.goto(other);
    await page.waitForLoadState("networkidle");
  }
  expect(large).toEqual([]);
  await page.goto(url());
  await total(page, "3 tokens, 12 characters");
  await expect.poll(() => large.length).toBe(1);

  const data = large[0] ?? "";
  expect(new URL(data).hostname).toBe("localhost");
  await page.route(data, (route) => route.abort());
  await page.goto(url());
  const message = page.getByText("The tokenizer did not load. Check your connection, then try again.");
  await expect(message).toBeVisible();
  await page.unroute(data);
  await page.getByRole("button", { name: "Try again" }).press("Enter");
  await total(page, "3 tokens, 12 characters");
  await expect(message).toBeHidden();
  await expect(page.getByRole("region", { name: "Tokenizer" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(field(page)).toBeFocused();
});

learnerTest("ten spaces are ten marks and 10 characters, and what is copied stays the real text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(url(""));
  await expect(page.getByText("0 characters", { exact: true })).toBeVisible();
  await field(page).pressSequentially(" ".repeat(10));
  const count = page.getByText("10 characters", { exact: true });
  await expect(count).toBeVisible();
  await expect(page.locator("span[dir=auto]").first().locator("svg")).toHaveCount(10);
  await expect(field(page)).toHaveValue(" ".repeat(10));
  await field(page).press("ControlOrMeta+a");
  await field(page).press("ControlOrMeta+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(" ".repeat(10));
  // End scrolls on a Mac, and leaves the text selected.
  await field(page).press("ArrowRight");
  await field(page).press("ControlOrMeta+v");
  await expect(page.getByText("20 characters", { exact: true })).toBeVisible();
  await field(page).fill("a\tb\nc");
  await expect(page.locator("span[dir=auto]").first().locator("svg")).toHaveCount(2);
});

learnerTest("the text of a guess can be copied as it really is, without the marks", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // No fixed space here: Chromium itself copies that as a normal one.
  const texts = [" ".repeat(15), "a  b\tc ", "one\ntwo", "\u200cx"];
  await page.goto(urlOf({ text: "", guesses: texts.map((text, i) => ({ label: `Text ${i}`, text })) }));
  for (const [i, text] of texts.entries()) {
    await page.locator("form li").nth(i).locator("span[dir=auto]").first().selectText();
    await page.keyboard.press("ControlOrMeta+c");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  }
});

learnerTest("the line with marks says when it shows only the start of a text", async ({ page }) => {
  await page.goto(url("ab ".repeat(66)));
  await expect(page.getByText("198 characters", { exact: true })).toBeVisible();
  await expect(page.getByText(/Only the first/)).toHaveCount(0);
  await field(page).fill("ab ".repeat(100));
  await expect(page.getByText("300 characters", { exact: true })).toBeVisible();
  await expect(page.getByText("Only the first 200 are shown here.")).toBeVisible();
  await expect(page.locator("span[dir=auto]").first().locator("svg")).toHaveCount(66);
});

learnerTest("in the merges view the field stays in its place when it is cleared", async ({ page }) => {
  await page.goto(urlOf({ text: "shopkeeper", view: "merges" }));
  await expect(page.getByRole("button", { name: "Next merge" })).toBeVisible();
  await field(page).focus();
  const top = async () => Math.round((await field(page).boundingBox())?.y ?? NaN);
  const before = await top();
  for (const text of ["", "a", "tokenizer"]) {
    await field(page).fill(text);
    await expect(page.getByText(`${text.length} character${text.length === 1 ? "" : "s"}`, { exact: true })).toBeVisible();
    if (text === "") await expect(page.getByText("Type a word to see its merges.")).toBeVisible();
    expect(await top()).toBe(before);
  }
});

learnerTest("the marks run in the order and the direction of the field", async ({ page }) => {
  const xOf = (word: string) =>
    page.locator("span[dir=auto]").first().getByText(word, { exact: true }).evaluate((element) => element.getBoundingClientRect().x);
  await page.goto(url("سلام hello world"));
  await expect(tokens(page).first()).toBeVisible();
  // English words inside a Persian line still run from left to right.
  expect(await xOf("hello")).toBeLessThan(await xOf("world"));
  expect(await xOf("سلام")).toBeGreaterThan(await xOf("world"));
});

learnerTest("a goal says when it is reached, and gives a hint when only the spaces are wrong", async ({ page }) => {
  await page.goto(spaces);
  await total(page, "3 tokens, 9 characters");
  const reached = page.getByText("Yes: 1 token", { exact: true });
  const hint = page.getByText("Close. Use one space, right at the front.").and(page.locator(":not([role=status])"));
  const spoken = page.locator("section [role=status]");
  await expect(reached).toHaveCount(0);
  await expect(hint).toHaveCount(0);

  await field(page).fill("mush rooms");
  await expect(hint).toBeVisible();
  await expect(spoken.filter({ hasText: "Close." })).toHaveText("Close. Use one space, right at the front.");
  await field(page).fill("  mushrooms");
  await expect(hint).toBeVisible();
  await field(page).fill("something else");
  await expect(hint).toHaveCount(0);

  await page.getByRole("button", { name: "Back to the start text" }).click();
  await field(page).press("Home");
  await field(page).press("Space");
  await expect(reached).toBeVisible();
  await expect(hint).toHaveCount(0);
  await expect(spoken.filter({ hasText: "Yes:" })).toHaveText("Yes: 1 token. The space in front is part of the token.");
});

learnerTest("a goal with a token count takes any other text with that count", async ({ page }) => {
  await page.goto(spaces);
  await goToStep(page, 2);
  await field(page).fill("two words");
  await expect(page.getByText("Yes: 2 tokens", { exact: true })).toBeVisible();
  await field(page).fill("now three words");
  await expect(page.getByText("Yes: 2 tokens", { exact: true })).toHaveCount(0);
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  learnerTest(`the merges view opens with Next merge on the screen at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(spaces);
    await goToStep(page, 3);
    const next = page.getByRole("button", { name: "Next merge" });
    const isOnScreen = async () => {
      await expect(next).toBeVisible();
      const barTop = (await page.locator("[data-bar]").boundingBox())?.y ?? 0;
      for (const part of [next, page.getByText(/^Press Next merge/)]) {
        const box = await part.boundingBox();
        expect(box?.y).toBeGreaterThanOrEqual(0);
        expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThanOrEqual(barTop);
      }
    };
    await isOnScreen();
    await page.reload();
    await expect(page.getByText("Step 3 of 4")).toBeVisible();
    await isOnScreen();
    // Opened again from elsewhere, the page is at its very top, above the extra line.
    await page.goto("/roadmap");
    await page.goto(spaces);
    await expect(page.getByText(/^About \d+ minutes in all/)).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await isOnScreen();
    await expect(page.getByRole("list", { name: "Tokens" })).toHaveCount(0);
    await next.click();
    await expect(page.getByText(/^1 of \d+ merges$/)).toBeVisible();

    await page.getByRole("button", { name: "See all tokens" }).click();
    await expect(tokens(page).first()).toBeVisible();
    await field(page).fill("mushrooms");
    await expect(page.getByText("Piece: “mushrooms”")).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

learnerTest("guesses stand beside the real counts after Check, with the keyboard only", async ({ page }) => {
  await page.goto(spaces);
  await goToStep(page, 4);
  const guess = (name: RegExp) => page.getByRole("textbox", { name });
  const [first, second, third] = [guess(/^Six spaces, 6 spaces\. Your guess$/), guess(/^A time/), guess(/^Three words/)];
  await expect(page.locator("form svg").first()).toBeVisible();
  await expect(page.locator("form li").first().locator("svg")).toHaveCount(6);
  await expect(page.getByText("Real count")).toHaveCount(0);
  await expect(field(page)).toHaveCount(0);

  await first.focus();
  await page.keyboard.type("6");
  await page.keyboard.press("Tab");
  await page.keyboard.type("۳");
  await expect(second).toHaveValue("3");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Write a whole number beside every text first/)).toBeVisible();
  await expect(third).toBeFocused();
  // Not a whole number, so it is asked for again and not made into another one.
  await page.keyboard.type("1e3");
  await page.keyboard.press("Enter");
  await expect(third).toHaveValue("1e3");
  await expect(third).toBeFocused();
  await expect(page.getByText("Real count")).toHaveCount(0);
  await third.fill("");
  await page.keyboard.type("4.7");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Check" })).toBeFocused();
  await page.keyboard.press("Enter");

  const rows = page.locator("form li");
  await expect(rows.nth(0)).toContainText("Real count 1 token");
  await expect(rows.nth(0)).toContainText("Spaces in a row share one token.");
  await expect(rows.nth(0)).not.toContainText("Same");
  await expect(rows.nth(1)).toContainText("3 tokens Same");
  await expect(rows.nth(2)).toContainText("3 tokens");
  await expect(first).toHaveValue("6");
  await expect(third).toHaveValue("4");
  await expect(first).toHaveAccessibleDescription("Real count 1 token");
  await expect(page.getByRole("button", { name: "Check" })).toBeFocused();
  await expect(page.locator("form [role=status]").last()).toHaveText(
    "Six spaces: you guessed 6, it is 1 token. A time: you guessed 3, it is 3 tokens. Three words: you guessed 4, it is 3 tokens.",
  );

  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("My own text");
  await total(page, "3 tokens, 11 characters");
});

learnerTest("guesses can be made without the tokenizer, and are kept until it comes", async ({ page }) => {
  const large = largeScripts(page);
  await page.goto(url());
  await expect.poll(() => large.length).toBe(1);
  const data = large[0] ?? "";
  await page.route(data, (route) => route.abort());
  await page.goto(urlOf({ text: "", guesses: [{ label: "Two spaces", text: "  " }] }));
  const guess = page.getByRole("textbox", { name: /^Two spaces/ });
  await guess.fill("2");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("The tokenizer did not load.")).toBeVisible();
  await expect(page.getByText("Real count")).toHaveCount(0);
  await page.unroute(data);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("form li")).toContainText("Real count 1 token");
  await expect(guess).toHaveValue("2");
});

learnerTest("goal, merges view and guesses pass axe in both themes at 375px, also from right to left", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const fits = async () => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(urlOf({ text: "سلام", goal: { text: " سلام", message: "آفرین", spaceHint: "یک فاصله" } }));
    await field(page).fill("  سلام");
    await expect(page.getByText("یک فاصله").first()).toBeVisible();
    await fits();
    await field(page).fill(" سلام");
    await expect(page.getByText(/^Yes: /).first()).toBeVisible();
    await fits();
    await page.goto(urlOf({ text: "کتابخانه", view: "merges" }));
    await page.getByRole("button", { name: "Next merge" }).click();
    await fits();
    await page.goto(urlOf({ text: "", guesses: [{ label: "سلام", text: "سلام  دنیا", explanation: "دو فاصله" }, { label: "Long", text: "-=".repeat(60) }] }));
    for (const guess of await page.getByRole("textbox").all()) await guess.fill("3");
    await fits();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.getByText("دو فاصله")).toBeVisible();
    await fits();
  }
});

const sent = "/lessons/what-gets-sent";
const comparison = (page: Page) => page.getByRole("region", { name: "Compare texts" });
const history = (page: Page) => page.getByRole("region", { name: "What a growing history costs" });
/** Words that are there to see, not their copy for screen readers. */
const seen = (scope: Locator, text: string | RegExp) => scope.getByText(text).and(scope.page().locator(":not([role=status])"));

learnerTest("two texts show their counts and the difference in words, also for a pasted pair", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(sent);
  await goToStep(page, 2);
  const scene = comparison(page);
  const [english, persian] = [scene.getByRole("textbox", { name: "English" }), scene.getByRole("textbox", { name: "Persian" })];
  await expect(seen(scene, "Persian: 2 times as many tokens as English, 10 instead of 5.")).toBeVisible();
  await expect(english).toHaveAccessibleDescription("5 tokens, 24 characters");
  await expect(persian).toHaveAccessibleDescription(/^10 tokens, /);
  await expect(scene.getByText("o200k_base")).toBeVisible();
  expect(await persian.evaluate((element) => getComputedStyle(element).direction)).toBe("rtl");
  expect(await english.evaluate((element) => getComputedStyle(element).direction)).toBe("ltr");

  await page.evaluate(() => navigator.clipboard.writeText("کتاب"));
  await english.press("ControlOrMeta+a");
  await english.press("ControlOrMeta+v");
  await expect(english).toHaveValue("کتاب");
  expect(await english.evaluate((element) => getComputedStyle(element).direction)).toBe("rtl");
  await persian.fill("کتاب");
  await expect(seen(scene, /^Persian: \d+ tokens?, as many as English\.$/)).toBeVisible();
  await persian.fill("");
  await expect(seen(scene, "Write something in two fields to compare them.")).toBeVisible();

  const spoken = scene.getByRole("status");
  await persian.fill("word ".repeat(300));
  await expect(seen(scene, /^1 text is too long to compare\./)).toBeVisible();
  await expect(persian).toHaveAccessibleDescription(/, only the first 1,000 characters$/);
  await expect(spoken).toHaveText(/Persian: \d+ tokens, only the first 1,000 characters\. 1 text is too long to compare\./);
  // An emoji can take many units, so far fewer than 1,000 characters are counted.
  await english.fill("👨‍👩‍👧".repeat(200));
  await expect(seen(scene, /^2 texts are too long to compare\./)).toBeVisible();
  await expect(english).toHaveAccessibleDescription(/, only the first 125 characters$/);
  await expect(spoken).toHaveText(/English: [\d,]+ tokens, only the first 125 characters\. .*2 texts are too long/);

  const back = scene.getByRole("button", { name: "Back to the start texts" });
  await back.click();
  await expect(english).toHaveValue("Please close the window.");
  await expect(back).toHaveAttribute("aria-disabled", "true");
  await expect(scene.getByRole("status")).toHaveText("Persian: 2 times as many tokens as English, 10 instead of 5.");
});

learnerTest("the tokens of both texts are there on request, each in its own direction", async ({ page }) => {
  await page.goto(sent);
  await goToStep(page, 2);
  const scene = comparison(page);
  await expect(scene.getByRole("list", { name: /^Tokens of/ })).toHaveCount(0);
  await scene.getByRole("button", { name: "See the tokens" }).press("Enter");
  const listOf = (label: string) => scene.getByRole("list", { name: `Tokens of ${label}` });
  await expect(listOf("English").getByRole("button")).toHaveCount(5);
  await expect(listOf("Persian").getByRole("button")).toHaveCount(10);
  await expect(listOf("Persian")).toHaveCSS("direction", "rtl");
  await expect(scene.getByText(/Tap a token to read more/)).toHaveCount(1);
  await listOf("Persian").getByRole("button").first().click();
  await expect(scene.getByText(/^Token 1 is \d+ bytes?\./)).toBeVisible();
});

learnerTest("a growing history shows exact totals, and its sliders work with the keyboard", async ({ page }) => {
  await page.goto(sent);
  await goToStep(page, 3);
  const scene = history(page);
  const amount = (name: string) => scene.locator("dl > div").filter({ hasText: name }).locator("dd");
  const [whole, once] = [amount("Every call sends the whole history"), amount("Each part sent once")];
  await expect(whole).toHaveText("55,000 tokens");
  await expect(once).toHaveText("10,000 tokens");
  await expect(scene.getByText(/^That is 5\.5 times as many/)).toBeVisible();
  await expect(scene.getByText(/input tokens sent\. It is not a price\./)).toBeVisible();
  const bars = scene.getByRole("img");
  await expect(bars).toHaveAccessibleName("10 bars, one for each call. Call 1 sends 1,000 tokens, call 10 sends 10,000.");

  const calls = scene.getByRole("slider", { name: "Number of calls" });
  await expect(calls).toHaveAttribute("aria-valuetext", "10");
  await calls.press("ArrowRight");
  await expect(calls).toHaveAttribute("aria-valuetext", "11");
  await expect(whole).toHaveText("66,000 tokens");
  await expect(page.getByText("Step 3 of")).toBeVisible();
  await calls.press("End");
  await expect(whole).toHaveText("210,000 tokens");
  await calls.press("Home");
  await expect(whole).toHaveText("1,000 tokens");
  await expect(scene.getByText("With one call there is nothing to send again.")).toBeVisible();
  await calls.fill("10");

  const added = scene.getByRole("slider", { name: "Tokens each call adds" });
  await added.press("ArrowLeft");
  await expect(added).toHaveAttribute("aria-valuetext", "900");
  await expect(whole).toHaveText("49,500 tokens");
  await added.press("ArrowRight");
  await expect(scene.getByRole("status").first()).toHaveText("Every call sends the whole history: 55,000 tokens. Each part sent once: 10,000 tokens.");

  const short = scene.getByRole("checkbox", { name: "Keep tool results short, at most 300 a call" });
  await expect(scene.getByText("Tick this to see what it saves.")).toBeVisible();
  await short.focus();
  const before = await short.boundingBox();
  await short.press("Space");
  expect(await short.boundingBox()).toEqual(before);
  await expect(whole).toHaveText("16,500 tokens");
  await expect(once).toHaveText("3,000 tokens");
  await expect(scene.getByText("This saves 38,500 of 55,000 tokens.").and(page.locator(":not([role=status])"))).toBeVisible();
  await expect(added).toHaveAttribute("aria-valuetext", "1,000, kept to 300");
  await added.press("Home");
  await expect(scene.getByText("Calls already add 300 tokens or less, so nothing changes.").and(page.locator(":not([role=status])"))).toBeVisible();
  await expect(whole).toHaveText("5,500 tokens");
});

/** The largest numbers and longest words that a lesson can bring. */
const longest = { calls: 20, tokensPerCall: 5000, shortTokensPerCall: 4900 };

for (const width of [320, 360, 375, 640, 768, 1024, 1100, 1280]) {
  learnerTest(`at ${width}px nothing in the history scene moves, whatever the sliders and the option say`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const props of [{ calls: 10, tokensPerCall: 1000, shortTokensPerCall: 300 }, longest]) {
      await page.goto(exampleOf("history-cost", props));
      const scene = history(page);
      const [calls, added] = [scene.getByRole("slider", { name: "Number of calls" }), scene.getByRole("slider", { name: "Tokens each call adds" })];
      await expect(calls).toBeVisible();
      const places = () =>
        scene.evaluate((section) =>
          [section, ...section.querySelectorAll("dd, [role=img], input, label")].map((element) => {
            const { x, y, height } = element.getBoundingClientRect();
            return [x + scrollX, y + scrollY, height].map(Math.round);
          }),
        );
      const before = await places();
      for (const isShort of [false, true]) {
        await scene.getByRole("checkbox").setChecked(isShort);
        for (const callsKey of ["Home", "ArrowRight", "End"]) {
          await calls.press(callsKey);
          for (const addedKey of ["Home", "ArrowRight", "End", "ArrowLeft"]) {
            await added.press(addedKey);
            expect(await places(), `${callsKey} ${addedKey} ${isShort}`).toEqual(before);
          }
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}

learnerTest("moving a slider is spoken once, after it stops, with what short results save", async ({ page }) => {
  await page.goto(exampleOf("history-cost", { calls: 10, tokensPerCall: 1000, shortTokensPerCall: 300 }));
  const scene = history(page);
  await scene.getByRole("checkbox").check();
  const status = scene.locator("[role=status], [aria-live]");
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText(/This saves 38,500 of 55,000 tokens\.$/);
  await status.evaluate((element) => {
    const heard: (string | null)[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => heard.push(element.textContent)).observe(element, { childList: true, characterData: true, subtree: true });
  });
  const calls = scene.getByRole("slider", { name: "Number of calls" });
  for (let press = 0; press < 5; press++) await calls.press("ArrowRight");
  await expect(status).toHaveText(/This saves 84,000 of 120,000 tokens\.$/);
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toHaveLength(1);
});

learnerTest("the bars grow with every step of both sliders, on one scale", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(exampleOf("history-cost", { calls: 10, tokensPerCall: 1000, shortTokensPerCall: 300 }));
  const scene = history(page);
  const [calls, added] = [scene.getByRole("slider", { name: "Number of calls" }), scene.getByRole("slider", { name: "Tokens each call adds" })];
  await expect(calls).toBeVisible();
  const heights = () =>
    scene.getByRole("img").evaluate((chart) => {
      const columns = [...chart.querySelectorAll("[data-call]")];
      const whole = columns[0]?.getBoundingClientRect().height ?? 0;
      return columns.map((column) => (column.lastElementChild?.getBoundingClientRect().height ?? 0) / whole);
    });
  expect((await heights()).at(-1)).toBeCloseTo(0.25, 2);

  for (const slider of [calls, added]) {
    await slider.press("Home");
    let last = 1;
    await expect.poll(async () => (last = (await heights()).at(-1) ?? 1)).toBeLessThan(0.06);
    const steps = Number(await slider.getAttribute("max")) / Number(await slider.getAttribute("step")) - 1;
    for (let step = 0; step < steps; step++) {
      await slider.press("ArrowRight");
      const before = last;
      await expect.poll(async () => (last = (await heights()).at(-1) ?? 0)).toBeGreaterThan(before);
    }
  }
  await expect.poll(async () => (await heights()).at(-1)).toBeCloseTo(1, 2);

  await added.fill("300");
  await expect.poll(async () => (await heights()).at(-1)).toBeCloseTo(0.15, 2);
  const plain = await heights();
  await added.fill("1700");
  await scene.getByRole("checkbox").check();
  await expect.poll(heights).toEqual(plain);
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  learnerTest(`totals, bars, sliders and the option show together at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(sent);
    await goToStep(page, 3);
    const scene = history(page);
    await expect(scene).toBeVisible();
    // At 1280 the start of the step is enough; on a phone the text above it scrolls away.
    if (width < 640) await scene.evaluate((element) => { scrollTo(0, element.getBoundingClientRect().top + scrollY); });
    const top = (await scene.boundingBox())?.y ?? -1;
    expect(top).toBeGreaterThanOrEqual(-1);
    const option = await scene.locator("label").last().boundingBox();
    const barTop = (await page.locator("[data-bar]").boundingBox())?.y ?? 0;
    expect((option?.y ?? Infinity) + (option?.height ?? 0)).toBeLessThanOrEqual(barTop);
  });
}

learnerTest("without a number for short tool results there is no such option", async ({ page }) => {
  await page.goto(exampleOf("history-cost", { calls: 3, tokensPerCall: 200 }));
  await expect(history(page).getByText("1,200 tokens")).toBeVisible();
  await expect(history(page).getByRole("checkbox")).toHaveCount(0);
});

learnerTest.describe("with a finger", () => {
  learnerTest.use({ hasTouch: true, viewport: { width: 375, height: 812 } });
  learnerTest("a drag moves a slider and nothing else, and the option stays under the finger", async ({ page }) => {
    await page.goto(sent);
    await goToStep(page, 3);
    const calls = history(page).getByRole("slider", { name: "Number of calls" });
    const short = history(page).getByRole("checkbox");
    const placeOf = () => short.evaluate((element) => element.getBoundingClientRect().top + scrollY);
    const before = await placeOf();
    await short.check();
    expect(await placeOf()).toBe(before);
    await short.uncheck();
    await calls.scrollIntoViewIfNeeded();
    const box = await calls.boundingBox();
    if (!box) throw new Error("The slider is not there.");
    expect(box.height).toBeGreaterThanOrEqual(44);
    const y = box.y + box.height / 2;
    const touch = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const [from, to] = [box.x + box.width / 2, box.x + box.width - 2];
    await send("touchStart", from);
    for (let part = 1; part <= 5; part++) await send("touchMove", from + ((to - from) * part) / 5);
    await send("touchEnd", to);
    await expect(calls).toHaveValue("20");
    await expect(page.getByText("Step 3 of")).toBeVisible();
  });
});

learnerTest("nothing of these scenes loads before its step, and the history never asks for the tokenizer", async ({ page }) => {
  const large = largeScripts(page);
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await page.goto(sent);
  await page.waitForLoadState("networkidle");
  const before = scripts.length;
  await expect(history(page)).toHaveCount(0);
  await expect(comparison(page)).toHaveCount(0);

  await goToStep(page, 3);
  await expect(history(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(scripts.length).toBeGreaterThan(before);
  expect(large).toEqual([]);

  await goToStep(page, 2);
  await expect(comparison(page).getByText("10 tokens", { exact: true })).toBeVisible();
  expect(large).toHaveLength(1);
});

learnerTest("both scenes pass axe and fit 375px in both themes, and reduced motion stops the bars", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const fits = async () => {
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const texts = [
      { label: "سلام", text: "سلام دنیا" },
      { label: "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW", text: "-=".repeat(60) },
      { label: "Yours", text: "" },
    ];
    await page.goto(exampleOf("compare-texts", { texts }));
    await comparison(page).getByRole("button", { name: "See the tokens" }).click();
    await fits();
    await page.goto(exampleOf("history-cost", longest));
    await expect(history(page).getByText("1,050,000 tokens")).toBeVisible();
    await history(page).getByRole("checkbox").check();
    await fits();
    const duration = await history(page).getByRole("img").locator("[style]").last().locator("..").evaluate((bar) => getComputedStyle(bar).transitionDuration);
    expect(parseFloat(duration)).toBeLessThan(0.001);
  }
});

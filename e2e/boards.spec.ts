import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { openSync, type Font } from "fontkit";
import { expect, learnerTest } from "./support/test";

const url = "/examples/boards/agent-loop";
const shown = (page: Page) =>
  page.locator("svg g[data-stage]").evaluateAll((stages) => stages.filter((stage) => getComputedStyle(stage).visibility === "visible").length);

learnerTest("a board reveals its stages, then lets the step go on", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(url);
  const next = page.getByRole("button", { name: /^Next (scene|step)$/ });
  await expect(page.getByText("Scene 1 of 4")).toBeVisible();
  expect(await shown(page)).toBe(1);
  for (const [i, title] of ["The agent uses a tool", 'A check asks "done?"', "Done means reply"].entries()) {
    await next.click();
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(`Scene ${i + 2} of 4`)).toBeVisible();
    await expect.poll(() => shown(page)).toBe(i + 2);
  }
  await expect(page.getByText("Arrow from Done? to Reply: yes.")).toBeAttached();
  await expect(page.getByText("The step goes on.")).toBeHidden();
  await expect(next).toHaveText("Next step");
  await next.click();
  await expect(page.getByText("The step goes on.")).toBeVisible();
  expect(errors).toEqual([]);
});

learnerTest("the arrow keys move through a board, and leave other controls alone", async ({ page }) => {
  await page.goto(url);
  // Tells which key presses the board used, as a lesson around it would.
  await page.evaluate(() => {
    const used: boolean[] = [];
    Object.assign(window, { used });
    window.addEventListener("keydown", (event) => used.push(event.defaultPrevented));
  });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Scene 2 of 4")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Scene 1 of 4")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { used: boolean[] }).used)).toEqual([false, true, true]);

  await page.getByRole("radio", { name: "Same as device" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Scene 1 of 4")).toBeVisible();
});

const map = (page: Page) => page.getByRole("button", { name: "Whole map" });
const drawing = (page: Page) => page.getByRole("group", { name: "Drawing" });
const zoom = (page: Page, name: "Zoom in" | "Zoom out" | "Fit") => page.getByRole("button", { name, exact: true });
/** The size of the smallest text of the drawing, in screen pixels. */
const smallestText = (page: Page) =>
  page.locator("section svg").evaluate((svg) => {
    const scale = (svg as SVGSVGElement).getScreenCTM()?.a ?? 0;
    return Math.min(...[...svg.querySelectorAll("text")].map((text) => Number(text.getAttribute("font-size")) * scale));
  });
const isAllInView = (page: Page) =>
  drawing(page).evaluate((view) => view.scrollWidth <= view.clientWidth && view.scrollHeight <= view.clientHeight);
/** Rounding of the browser's own sizes. */
const readable = 11.99;

learnerTest("the whole map opens at any stage, and goes back to the one that was left", async ({ page }) => {
  await page.goto(url);
  await page.getByRole("button", { name: "Next scene" }).click();
  await map(page).click();
  await expect.poll(() => shown(page)).toBe(4);
  await expect(map(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Back to scenes" }).click();
  await expect(page.getByText("Scene 2 of 4")).toBeVisible();
  await expect(map(page)).toBeFocused();
  await expect.poll(() => shown(page)).toBe(2);
});

for (const [width, height] of [[1280, 800], [375, 812]] as const) {
  learnerTest(`at ${width}px the whole map opens readable, and zooms from all of it to large`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const id of ["agent-loop", "queue-flow", "two-searches"]) {
      await page.goto(`/examples/boards/${id}`);
      await map(page).click();
      await expect.poll(() => smallestText(page), id).toBeGreaterThanOrEqual(readable);
      for (const button of await page.locator("section button").all()) {
        const { width: w = 0, height: h = 0 } = (await button.boundingBox()) ?? {};
        expect(Math.min(w, h), (await button.textContent()) ?? "").toBeGreaterThanOrEqual(44);
      }

      // A small drawing already shows whole, and then this button is off.
      await zoom(page, "Fit").press("Enter");
      await expect.poll(() => isAllInView(page), id).toBe(true);
      await expect(zoom(page, "Fit")).toHaveAttribute("aria-disabled", "true");
      await expect(zoom(page, "Zoom out")).toHaveAttribute("aria-disabled", "true");
      const fitted = await smallestText(page);
      const place = await zoom(page, "Zoom in").boundingBox();

      // More presses than there are sizes; the last ones do nothing.
      for (let press = 0; press < 8; press++) await zoom(page, "Zoom in").press("Enter");
      await expect(zoom(page, "Zoom in")).toHaveAttribute("aria-disabled", "true");
      expect(await smallestText(page)).toBeGreaterThanOrEqual(readable);
      expect(await smallestText(page)).toBeGreaterThan(fitted);
      // The buttons stay where they are, so a second press does what the first did.
      expect(await zoom(page, "Zoom in").boundingBox()).toEqual(place);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await zoom(page, "Zoom out").click();
      await expect(zoom(page, "Zoom in")).not.toHaveAttribute("aria-disabled", "true");
    }
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  learnerTest(`with ${reducedMotion} for reduced motion, zooming keeps the middle, and a mouse can drag the whole map`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(url);
    await map(page).click();
    const scrolled = () => drawing(page).evaluate((view) => ({ x: view.scrollLeft, y: view.scrollTop }));
    const middle = () =>
      page.locator("section svg").evaluate((svg) => {
        const view = svg.closest("[role=group]")?.getBoundingClientRect() ?? new DOMRect();
        const point = new DOMPoint(view.x + view.width / 2, view.y + view.height / 2).matrixTransform((svg as SVGSVGElement).getScreenCTM()?.inverse());
        return point.x;
      });
    expect(await scrolled()).toEqual({ x: 0, y: 0 });
    const box = await drawing(page).boundingBox();
    if (!box) throw new Error("There is no drawing.");
    await page.mouse.move(box.x + 300, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 100, { steps: 4 });
    await page.mouse.up();
    expect((await scrolled()).x).toBeCloseTo(200, -1);
    // With the button up, it stays.
    await page.mouse.move(box.x + 50, box.y + 100);
    expect((await scrolled()).x).toBeCloseTo(200, -1);
    const before = await middle();
    await zoom(page, "Zoom in").click();
    await expect.poll(async () => Math.abs((await middle()) - before)).toBeLessThan(3);
  });
}

learnerTest("a held arrow key moves a board once, and scrolls a map only when it is wider than its view", async ({ page }) => {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(page.getByText("Scene 2 of 4")).toBeVisible();
  await map(page).click();
  await zoom(page, "Fit").press("Enter");
  await expect(page.getByText(/^Drag/).filter({ visible: true })).toHaveCount(0);
  await drawing(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Scene 3 of 4")).toBeVisible();
});

learnerTest("a drag that the map's closing cut short does not go on in the next map", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(url);
  await map(page).click();
  const box = await drawing(page).boundingBox();
  if (!box) throw new Error("There is no drawing.");
  await page.mouse.move(box.x + 200, box.y + 100);
  await page.mouse.down();
  await page.getByRole("button", { name: "Back to scenes" }).press("Enter");
  await page.mouse.up();
  await map(page).press("Enter");
  await page.mouse.move(box.x + 50, box.y + 100);
  expect(await drawing(page).evaluate((view) => view.scrollLeft)).toBe(0);
});

learnerTest("with a mouse, the hint names the buttons and the arrow keys", async ({ page }) => {
  await page.goto(url);
  await expect(page.getByText("Use the buttons, or the left and right arrow keys.")).toBeVisible();
  await expect(page.getByText(/swipe/i)).toBeHidden();
});

learnerTest.describe("on a touch screen", () => {
  learnerTest.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  /** A finger that goes over the drawing, as the browser itself sees it, so that it also scrolls. */
  async function swipe(page: Page, by: { x?: number; y?: number }) {
    const box = await drawing(page).boundingBox();
    if (!box) throw new Error("There is no drawing.");
    const client = await page.context().newCDPSession(page);
    const from = { x: box.x + box.width / 2 - (by.x ?? 0) / 2, y: box.y + box.height / 2 - (by.y ?? 0) / 2 };
    const send = (type: "touchStart" | "touchMove" | "touchEnd", part: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: from.x + (by.x ?? 0) * part, y: from.y + (by.y ?? 0) * part }],
      });
    await send("touchStart", 0);
    for (let move = 1; move <= 8; move++) await send("touchMove", move / 8);
    await send("touchEnd", 1);
    await client.detach();
  }
  const left = (page: Page) => drawing(page).evaluate((view) => view.scrollLeft);
  const scrollTo = async (page: Page, end: "left" | "right") => {
    await drawing(page).evaluate((view, to) => { view.scrollTo({ left: to === "left" ? 0 : view.scrollWidth, behavior: "instant" }); }, end);
  };

  learnerTest("the hint names swiping and no arrow keys", async ({ page }) => {
    await page.goto(url);
    await expect(page.getByText("Use the buttons, or swipe the drawing.")).toBeVisible();
    await expect(page.getByText(/arrow keys/)).toBeHidden();
  });

  learnerTest("a swipe scrolls a wide drawing first, and changes the scene only at its edge", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await scrollTo(page, "left");
    await swipe(page, { x: -200 });
    await expect.poll(() => left(page)).toBeGreaterThan(100);
    await expect(page.getByText("Scene 1 of 4")).toBeVisible();

    await scrollTo(page, "right");
    await swipe(page, { x: -200 });
    await expect(page.getByText("Scene 2 of 4")).toBeVisible();

    await scrollTo(page, "right");
    const rightEdge = await left(page);
    await swipe(page, { x: 200 });
    // A quick finger gives it a push, which can take it all the way to the left.
    await expect.poll(() => left(page)).toBeLessThan(rightEdge - 100);
    await expect(page.getByText("Scene 2 of 4")).toBeVisible();
    await scrollTo(page, "left");
    await swipe(page, { x: 200 });
    await expect(page.getByText("Scene 1 of 4")).toBeVisible();
  });

  learnerTest("a short, an upright or a whole-map swipe changes no scene", async ({ page }) => {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await scrollTo(page, "right");
    await swipe(page, { x: -25 });
    await swipe(page, { x: -60, y: -160 });
    await expect(page.getByText("Scene 1 of 4")).toBeVisible();
    await map(page).click();
    await zoom(page, "Fit").click();
    await swipe(page, { x: -200 });
    await expect(page.getByRole("button", { name: "Back to scenes" })).toBeVisible();
    await page.getByRole("button", { name: "Back to scenes" }).click();
    await expect(page.getByText("Scene 1 of 4")).toBeVisible();
  });

  learnerTest("while the page is zoomed in with two fingers, moving over it changes no scene", async ({ page }) => {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await scrollTo(page, "right");
    await drawing(page).evaluate((view) => {
      view.scrollIntoView({ block: "start" });
      view.addEventListener("touchend", () => { view.setAttribute("data-touched", ""); });
    });
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    await expect.poll(() => page.evaluate(() => window.visualViewport?.scale)).toBe(2);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: 200 }] });
    await send("touchStart", 340);
    for (let x = 310; x >= 60; x -= 25) await send("touchMove", x);
    await send("touchEnd", 60);
    await expect(drawing(page)).toHaveAttribute("data-touched");
    await expect(page.getByText("Scene 1 of 4")).toBeVisible();
  });

  learnerTest("a swipe on the last scene lets the step go on, as Next does", async ({ page }) => {
    await page.goto(url);
    for (let press = 0; press < 3; press++) await page.getByRole("button", { name: "Next scene" }).click();
    await expect(page.getByText("Scene 4 of 4")).toBeVisible();
    await page.waitForTimeout(600);
    await scrollTo(page, "right");
    await swipe(page, { x: -200 });
    await expect(page.getByText("The step goes on.")).toBeVisible();
  });
});

const phone = { width: 375, height: 812 };
const more = (page: Page) => page.getByRole("button", { name: /^More (to the (right|left)|below|above)$/ });

/** The names of the boxes the active stage adds that are not fully in view, and the size of its smallest text. */
function newOutOfView(page: Page, stage: number, parts: string[]) {
  return page.locator("section svg").evaluate(
    async (svg, { stage, parts }) => {
      // A new stage is scrolled to with the next frame.
      for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
      const view = svg.closest("[role=group]")?.getBoundingClientRect();
      const matrix = (svg as SVGSVGElement).getScreenCTM();
      if (!view || !matrix) throw new Error("There is no drawing.");
      const sizes = [...svg.querySelectorAll(`g[data-stage="${stage}"] text`)].map((text) => Number(text.getAttribute("font-size")) * matrix.a);
      const outside = parts.filter((part) => {
        const [x = 0, y = 0, w = 0, h = 0] = part.split(" ").map(Number);
        const [from, to] = [new DOMPoint(x, y).matrixTransform(matrix), new DOMPoint(x + w, y + h).matrixTransform(matrix)];
        return from.x < view.left - 1 || from.y < view.top - 1 || to.x > view.right + 1 || to.y > view.bottom + 1;
      });
      return { outside, smallest: Math.min(...sizes) };
    },
    { stage, parts },
  );
}

for (const id of ["agent-loop", "queue-flow", "two-searches"]) {
  learnerTest(`at 375px every new shape of ${id} is in view, or a button brings it there`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/examples/boards/${id}`);
    const file = await readFile(`fixtures/vault/Boards/${id}.light.svg`, "utf8");
    const stages = [...file.matchAll(/data-parts="([^"]+)"/g)].map(([, parts = ""]) => parts.split(","));
    expect(stages.length).toBeGreaterThan(1);
    for (const [i, parts] of stages.entries()) {
      await expect(page.getByText(`Scene ${i + 1} of ${stages.length}`)).toBeVisible();
      let missing = new Set(parts);
      await expect(async () => {
        const { outside, smallest } = await newOutOfView(page, i + 1, parts);
        expect(smallest).toBeGreaterThan(9.9);
        expect(await more(page).count()).toBe(outside.length ? 1 : 0);
        missing = new Set(outside);
      }).toPass({ timeout: 5000 });
      for (let press = 0; missing.size && press < parts.length; press++) {
        const before = missing.size;
        await more(page).press("Enter");
        await expect(async () => {
          const { outside } = await newOutOfView(page, i + 1, [...missing]);
          expect(outside.length).toBeLessThan(before);
          missing = new Set(outside);
        }).toPass({ timeout: 5000 });
      }
      expect([...missing], `stage ${i + 1}`).toEqual([]);
      if (i + 1 < stages.length) await page.getByRole("button", { name: "Next scene" }).click();
    }
    await map(page).click();
    await expect(more(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

learnerTest("the button to a hidden shape is large enough, reachable by keyboard, and names the way", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/examples/boards/two-searches");
  await expect(more(page)).toHaveText("More to the right");
  expect((await more(page).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await map(page).focus();
  await page.keyboard.press("Tab");
  await expect(more(page)).toBeFocused();
  // Pressing it moves the drawing, not the stage.
  await page.keyboard.press("Enter");
  await expect(page.getByText("Scene 1 of 3")).toBeVisible();
  await expect(more(page)).toBeFocused();
});

learnerTest("keyboard focus stays on the board when the button to a hidden shape goes away", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/examples/boards/two-searches");
  await more(page).focus();
  // The whole map has its own ways to move.
  await map(page).dispatchEvent("click");
  await expect(more(page)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Drawing" })).toBeFocused();
});

learnerTest("a small board is not blown up on a wide screen", async ({ page }) => {
  await page.goto("/examples/boards/queue-flow");
  const svg = page.locator("section svg");
  const width = Number((await svg.getAttribute("viewBox"))?.split(" ")[2]);
  const drawn = async () => ((await svg.boundingBox())?.width ?? 0) / width;
  expect(await drawn()).toBeLessThanOrEqual(1.151);
  await map(page).click();
  expect(await drawn()).toBeLessThanOrEqual(1.151);
});

learnerTest("the browser draws board text in the hand-drawn font, as wide as it was measured", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  // Whole pixels for every letter mean that the browser rounds them, as Chromium on Linux does by default.
  const { family, texts } = await page.locator("section svg").evaluate((svg) => {
    const scale = (svg as SVGSVGElement).getScreenCTM()?.a ?? 0;
    return {
      family: getComputedStyle(svg).fontFamily,
      texts: [...svg.querySelectorAll("text")].map((element) => {
        const { textContent: text } = element;
        const width = element.getComputedTextLength();
        const advances = Array.from(text, (_, i) => (element.getSubStringLength(i, 1) * scale).toFixed(2)).join(" ");
        return { text, size: Number(element.getAttribute("font-size")), width, advances };
      }),
    };
  });
  expect(family).toMatch(/handDrawn/i);
  expect(await page.evaluate(() => [...document.fonts].filter((font) => /handDrawn/i.test(font.family)).map((font) => font.status))).toContain("loaded");
  expect(texts.length).toBeGreaterThan(15);
  // The generator measures with the same font file and the same library.
  const font = openSync("src/boards/font/excalifont-latin.woff2") as Font;
  const different = texts.flatMap(({ text, size, width, advances }) => {
    const measured = (font.layout(text).advanceWidth / font.unitsPerEm) * size;
    if (Math.abs(width - measured) < 1) return [];
    return `"${text}": measured ${measured.toFixed(2)}, drawn ${width.toFixed(2)}, letters in screen pixels ${advances}`;
  });
  expect(different).toEqual([]);
});

learnerTest("a board passes axe in both themes, and reduced motion stops the fading", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(url);
    await page.getByRole("button", { name: "Next scene" }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await map(page).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  const motion = await page.locator("svg g[data-stage='2']").evaluate((group) => {
    const view = group.closest("[role=group]");
    return [parseFloat(getComputedStyle(group).transitionDuration) < 0.001, view && getComputedStyle(view).scrollBehavior];
  });
  expect(motion).toEqual([true, "auto"]);
});

import { readFile } from "node:fs/promises";
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { openSync, type Font } from "fontkit";
import { expect, learnerTest } from "./support/test";

const url = "/examples/boards/agent-loop";
const shown = (page: Page) =>
  page.locator("svg g[data-stage]").evaluateAll((stages) => stages.filter((stage) => getComputedStyle(stage).visibility === "visible").length);

learnerTest("a board reveals its stages, then the whole map, then lets the step go on", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(url);
  const next = page.getByRole("button", { name: "Next" });
  await expect(page.getByText("1 of 4")).toBeVisible();
  expect(await shown(page)).toBe(1);
  for (const [i, title] of ["The agent uses a tool", 'A check asks "done?"', "Done means reply"].entries()) {
    await next.click();
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(`${i + 2} of 4`)).toBeVisible();
    await expect.poll(() => shown(page)).toBe(i + 2);
  }
  await expect(page.getByText("Arrow from Done? to Reply: yes.")).toBeAttached();
  await next.click();
  await expect(page.getByRole("button", { name: "Whole map" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("The step goes on.")).toBeHidden();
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
  await expect(page.getByText("2 of 4")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("1 of 4")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { used: boolean[] }).used)).toEqual([false, true, true]);

  await page.getByRole("radio", { name: "Same as device" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("1 of 4")).toBeVisible();
});

learnerTest("the whole map can be opened at any stage and closed again", async ({ page }) => {
  await page.goto(url);
  const map = page.getByRole("button", { name: "Whole map" });
  await map.click();
  await expect.poll(() => shown(page)).toBe(4);
  await map.click();
  await expect(page.getByText("1 of 4")).toBeVisible();
  await expect.poll(() => shown(page)).toBe(1);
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
      await expect(page.getByText(`${i + 1} of ${stages.length}`)).toBeVisible();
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
      await page.getByRole("button", { name: "Next" }).click();
    }
    await expect(more(page)).toHaveCount(0);
    const svg = await page.locator("section svg").boundingBox();
    expect(svg?.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

learnerTest("the button to a hidden shape is large enough, reachable by keyboard, and names the way", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/examples/boards/two-searches");
  await expect(more(page)).toHaveText("More to the right");
  expect((await more(page).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await page.getByRole("button", { name: "Whole map" }).focus();
  await page.keyboard.press("Tab");
  await expect(more(page)).toBeFocused();
  // Pressing it moves the drawing, not the stage.
  await page.keyboard.press("Enter");
  await expect(page.getByText("1 of 3")).toBeVisible();
  await expect(more(page)).toBeFocused();
});

learnerTest("keyboard focus stays on the board when the button to a hidden shape goes away", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/examples/boards/two-searches");
  await more(page).focus();
  // On to the whole map, where nothing is hidden.
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowRight");
  await expect(more(page)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Drawing" })).toBeFocused();
});

learnerTest("a small board is not blown up on a wide screen", async ({ page }) => {
  await page.goto("/examples/boards/queue-flow");
  const svg = page.locator("section svg");
  const width = Number((await svg.getAttribute("viewBox"))?.split(" ")[2]);
  const drawn = async () => ((await svg.boundingBox())?.width ?? 0) / width;
  expect(await drawn()).toBeLessThanOrEqual(1.151);
  await page.getByRole("button", { name: "Whole map" }).click();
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
    await page.getByRole("button", { name: "Next" }).click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  }
  const motion = await page.locator("svg g[data-stage='2']").evaluate((group) => {
    const view = group.closest("[role=group]");
    return [parseFloat(getComputedStyle(group).transitionDuration) < 0.001, view && getComputedStyle(view).scrollBehavior];
  });
  expect(motion).toEqual([true, "auto"]);
});

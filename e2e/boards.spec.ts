import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { measure } from "../src/boards/measure";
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

learnerTest("at 375px each stage is in view with text of at least 12px, and the map fits", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  for (const [i, name] of ["Question", "Tools", "Done?", "Reply"].entries()) {
    await expect(page.getByText(`${i + 1} of 4`)).toBeVisible();
    const seen = await page.locator(`svg g[data-stage="${i + 1}"]`).evaluate((group, title) => {
      const view = group.closest("[role=group]")?.getBoundingClientRect();
      const box = [...group.querySelectorAll("text")].find((text) => text.textContent === title)?.getBoundingClientRect();
      if (!view || !box) return undefined;
      return {
        size: 16 * ((group as SVGGElement).getScreenCTM()?.a ?? 0),
        isInView: box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom,
      };
    }, name);
    expect(seen?.size).toBeGreaterThanOrEqual(12);
    expect(seen?.isInView, name).toBe(true);
    await page.getByRole("button", { name: "Next" }).click();
  }
  const svg = await page.locator("svg[role=img]").boundingBox();
  expect(svg?.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

learnerTest("the browser draws board text in the hand-drawn font, as wide as it was measured", async ({ page }) => {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const { family, texts } = await page.locator("section svg").evaluate((svg) => {
    const scale = (svg as SVGSVGElement).getScreenCTM()?.a ?? 0;
    return {
      family: getComputedStyle(svg).fontFamily,
      texts: [...svg.querySelectorAll("text")].map((element) => {
        const { textContent: text } = element;
        const width = element.getComputedTextLength();
        const advances = [...text].map((_, i) => (element.getSubStringLength(i, 1) * scale).toFixed(2)).join(" ");
        element.style.textRendering = "geometricPrecision";
        const precise = element.getComputedTextLength();
        element.style.textRendering = "";
        return { text, size: Number(element.getAttribute("font-size")), width, advances, precise };
      }),
    };
  });
  expect(family).toMatch(/handDrawn/i);
  expect(await page.evaluate(() => [...document.fonts].filter((font) => /handDrawn/i.test(font.family)).map((font) => font.status))).toContain("loaded");
  expect(texts.length).toBeGreaterThan(15);
  const different = texts.flatMap(({ text, size, width, advances, precise }) => {
    const measured = measure(text, size);
    if (Math.abs(width - measured) < 1) return [];
    return `"${text}": measured ${measured.toFixed(2)}, drawn ${width.toFixed(2)}, geometricPrecision ${precise.toFixed(2)}, letters in screen pixels ${advances}`;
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

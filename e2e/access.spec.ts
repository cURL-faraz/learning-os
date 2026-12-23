import { discoverEntries, publicExports } from "../tests/support/routes";
import { expect, learnerTest, test } from "./support/test";

for (const { file, kind, url } of discoverEntries("src")) {
  if (file in publicExports || kind === "actions") continue;

  test(`${file} refuses an anonymous request`, async ({ request }) => {
    if (kind === "screen") {
      const response = await request.get(url, { maxRedirects: 0 });
      expect(response.status()).toBe(307);
      expect(response.headers()["location"]).toBe("/login");
      return;
    }
    const statuses = await Promise.all(
      ["GET", "POST", "PUT", "PATCH", "DELETE"].map(async (method) =>
        (await request.fetch(url, { method, maxRedirects: 0 })).status(),
      ),
    );
    expect(statuses).toContain(401);
    expect(statuses.filter((status) => status !== 401 && status !== 405)).toEqual([]);
  });
}

test("logging in goes to GitHub, for this app", async ({ page }) => {
  await page.route("https://github.com/**", (route) => route.fulfill({ body: "GitHub" }));
  await page.goto("/");
  await page.getByRole("button", { name: "Log in with GitHub" }).click();
  await page.waitForURL("https://github.com/login/oauth/authorize**");
  const { searchParams } = new URL(page.url());
  expect(searchParams.get("client_id")).toBe("e2e-client");
  expect(searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/callback\/github$/);
});

test("a refused account sees why, and can try another", async ({ page }) => {
  await page.goto("/login/refused?error=not_the_learner");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This GitHub account can’t log in");
  await expect(page.getByRole("button", { name: "Use another account" })).toBeVisible();
});

test("a login that breaks off lands on the refused page", async ({ page }) => {
  await page.goto("/api/auth/callback/github?error=access_denied&state=forged");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Login did not finish");
});

learnerTest("the learner moves between Today and Roadmap, then logs out for good", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How much time do you have?");
  await page.getByRole("navigation").getByRole("link", { name: "Roadmap" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice path");
  await expect(page.getByRole("link", { name: "Roadmap" })).toHaveAttribute("aria-current", "page");

  const before = await context.cookies();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await context.addCookies(before);
  await page.goto("/roadmap");
  await expect(page).toHaveURL("/login");
});

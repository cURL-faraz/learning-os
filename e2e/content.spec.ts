import { expect, learnerTest, test } from "./support/test";

learnerTest("the learner sees when the vault was read and can read it again", async ({ page }) => {
  await page.goto("/roadmap");
  await expect(page.getByText(/^Last read .* UTC\.$/)).toBeVisible();
  const answered = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: "Refresh vault" }).click();
  expect((await answered).status()).toBe(200);
  await expect(page.getByText(/^Last read .* UTC\.$/)).toBeVisible();
});

learnerTest("the learner sees which roadmap is in the vault", async ({ page }) => {
  await page.goto("/roadmap");
  await expect(page.getByRole("listitem").filter({ hasText: "Practice path" })).toContainText("2 layers, 3 nodes");
  await expect(page.getByText("no roadmap")).toHaveCount(0);
});

test("the webhook does not exist while the vault is a folder", async ({ request }) => {
  const response = await request.post("/api/content/webhook", { data: { ref: "refs/heads/main" } });
  expect(response.status()).toBe(404);
});

learnerTest.describe("without a vault", () => {
  learnerTest.use({ baseURL: "http://localhost:3124" });

  learnerTest("every page works, and the learner reads what to do", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    await page.goto("/roadmap");
    await expect(page.getByText("No vault connected yet.")).toContainText("VAULT_REPOSITORY");
    await expect(page.getByRole("button", { name: "Refresh vault" })).toHaveCount(0);
  });

  test("login is still there, and the webhook is not", async ({ page, request }) => {
    await page.goto("http://localhost:3124/roadmap");
    await expect(page).toHaveURL(/\/login/);
    const response = await request.post("http://localhost:3124/api/content/webhook", { data: {} });
    expect(response.status()).toBe(404);
  });
});

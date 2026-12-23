import { expect, learnerTest, test } from "./support/test";

learnerTest("the learner sees when the vault was read and can read it again", async ({ page }) => {
  await page.goto("/roadmap");
  await expect(page.getByText(/^Last read .* UTC\.$/)).toBeVisible();
  const answered = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: "Refresh vault" }).click();
  expect((await answered).status()).toBe(200);
  await expect(page.getByText(/^Last read .* UTC\.$/)).toBeVisible();
});

test("the webhook does not exist while the vault is a folder", async ({ request }) => {
  const response = await request.post("/api/content/webhook", { data: { ref: "refs/heads/main" } });
  expect(response.status()).toBe(404);
});

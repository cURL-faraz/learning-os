import { expect, learnerTest, test, withVaultFiles } from "./support/test";

learnerTest("a healthy vault is one small line, which offers to read it again", async ({ page }) => {
  await page.goto("/roadmap");
  await expect(page.getByText("The vault needs attention")).toHaveCount(0);
  const refresh = page.getByRole("button", { name: "Refresh vault" });
  await expect(refresh).toBeHidden();
  await page.getByText(/^Vault last read/).click();

  await expect(refresh).toBeVisible();
});

learnerTest("Refresh shows what was added to the vault since", async ({ page }) => {
  const added = "id: just-added\ntitle: Just added\nlayers: [{ id: one, title: One, nodes: [] }]\n";
  const link = page.getByRole("link", { name: "Just added" });
  await page.goto("/roadmap");
  await expect(link).toHaveCount(0);
  await withVaultFiles(page, { "Roadmaps/just-added.yaml": added }, async () => {
    await expect(link).toBeVisible();
  });
  await expect(link).toHaveCount(0);
});

test("the webhook does not exist while the vault is a folder", async ({ request }) => {
  const response = await request.post("/api/content/webhook", { data: { ref: "refs/heads/main" } });
  expect(response.status()).toBe(404);
});

learnerTest.describe("without a vault", () => {
  learnerTest.use({ baseURL: "http://localhost:3124" });

  learnerTest("every page works, and the learner reads what to do", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Connect your vault" })).toBeVisible();
    await page.getByRole("link", { name: "See what to do" }).click();
    await expect(page.getByText("No vault connected yet")).toBeVisible();
    await expect(page.getByText("VAULT_REPOSITORY")).toBeVisible();
    await expect(page.getByRole("button", { name: "Refresh vault" })).toHaveCount(0);
  });

  test("login is still there, and the webhook is not", async ({ page, request }) => {
    await page.goto("http://localhost:3124/roadmap");
    await expect(page).toHaveURL(/\/login/);
    const response = await request.post("http://localhost:3124/api/content/webhook", { data: {} });
    expect(response.status()).toBe(404);
  });
});

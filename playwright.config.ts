import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { writeBrowserVault } from "./tests/support/long-path";

const appPort = 3123;
const databasePort = 54329;
/** The same app without a vault, as it is right after the first deployment. */
const noVaultPort = 3124;

// Playwright loads this file in every process; children inherit the first one's values.
process.env["E2E_AUTH_SECRET"] ??= randomBytes(32).toString("hex");
process.env["E2E_DATABASE_URL"] ??= `postgres://postgres@127.0.0.1:${databasePort}/postgres`;
process.env["E2E_VAULT"] ??= writeBrowserVault();

const appServer = (name: string, port: number, vault: string) => ({
  name,
  command: `npx next start --port ${port}`,
  url: `http://localhost:${port}/login/refused`,
  reuseExistingServer: false,
  env: {
    DATABASE_URL: process.env["E2E_DATABASE_URL"] ?? "",
    BETTER_AUTH_SECRET: process.env["E2E_AUTH_SECRET"] ?? "",
    BETTER_AUTH_URL: `http://localhost:${port}`,
    GITHUB_CLIENT_ID: "e2e-client",
    GITHUB_CLIENT_SECRET: "e2e-client-secret",
    ALLOWED_GITHUB_ID: "1001",
    VAULT_FOLDER: vault,
    VAULT_REPOSITORY: "",
    VAULT_READ_TOKEN: "",
    VAULT_WEBHOOK_SECRET: "",
    NOTES_WRITE_TOKEN: "",
    EXCHANGE_REPOSITORY: "",
    // A made-up name. The tests answer for it: nothing goes to Telegram.
    ASK_TELEGRAM_CHAT: "sample_answers_bot",
    SHOW_EXAMPLES: "yes",
  },
});

export default defineConfig({
  testDir: "e2e",
  // Tests share one learner in one database, so they take turns.
  workers: 1,
  forbidOnly: Boolean(process.env["CI"]),
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${appPort}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "database",
      command: `node e2e/support/database-server.ts ${databasePort}`,
      port: databasePort,
      reuseExistingServer: false,
    },
    appServer("app", appPort, process.env["E2E_VAULT"]),
    appServer("app without a vault", noVaultPort, ""),
  ],
});

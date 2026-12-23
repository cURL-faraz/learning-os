import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const appPort = 3123;
const databasePort = 54329;

// Playwright loads this file in every process; children inherit the first one's values.
process.env["E2E_AUTH_SECRET"] ??= randomBytes(32).toString("hex");
process.env["E2E_DATABASE_URL"] ??= `postgres://postgres@127.0.0.1:${databasePort}/postgres`;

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
    {
      name: "app",
      command: `npx next start --port ${appPort}`,
      url: `http://localhost:${appPort}/login/refused`,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: process.env["E2E_DATABASE_URL"],
        BETTER_AUTH_SECRET: process.env["E2E_AUTH_SECRET"],
        BETTER_AUTH_URL: `http://localhost:${appPort}`,
        GITHUB_CLIENT_ID: "e2e-client",
        GITHUB_CLIENT_SECRET: "e2e-client-secret",
        ALLOWED_GITHUB_ID: "1001",
        VAULT_FOLDER: "fixtures/vault",
        VAULT_REPOSITORY: "",
      },
    },
  ],
});

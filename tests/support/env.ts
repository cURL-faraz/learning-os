import { randomBytes } from "node:crypto";
import { vi } from "vitest";

export const LEARNER_GITHUB_ID = "1001";

/** A complete, throwaway environment. `undefined` removes a variable. */
export function stubEnv(overrides: Record<string, string | undefined> = {}): void {
  const values = {
    DATABASE_URL: "pglite:memory",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: "http://localhost:3000",
    GITHUB_CLIENT_ID: "test-client",
    GITHUB_CLIENT_SECRET: "test-client-secret",
    ALLOWED_GITHUB_ID: LEARNER_GITHUB_ID,
    ASK_TELEGRAM_CHAT: "",
    NOTES_WRITE_TOKEN: "",
    EXCHANGE_REPOSITORY: "",
    QUIZ_TIME_ZONE: "",
    VAULT_FOLDER: "fixtures/vault",
    ...overrides,
  };
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

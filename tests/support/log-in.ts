import { createHmac } from "node:crypto";
import { vi } from "vitest";
import { LEARNER_GITHUB_ID, stubEnv } from "./env";
import { browserCookies } from "./next-headers";

const secret = "s".repeat(32);

/** Loads the app afresh, with a learner who is logged in. */
export async function logIn(env: Record<string, string>): Promise<void> {
  vi.resetModules();
  stubEnv({ BETTER_AUTH_SECRET: secret, ...env });
  const { getDb, learner, loginAccount, loginSession, vaultSnapshot } = await import("@/db");
  const db = await getDb();
  await db.delete(learner);
  await db.delete(vaultSnapshot);
  const token = "token";
  await db.insert(learner).values({ id: "me", name: "Learner", email: "learner@example.test" });
  await db.insert(loginAccount).values({ id: "a", providerId: "github", accountId: LEARNER_GITHUB_ID, userId: "me" });
  await db.insert(loginSession).values({ id: "s", token, userId: "me", expiresAt: new Date(Date.now() + 3_600_000) });
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  browserCookies.set("learning-os.session_token", `${token}.${signature}`);
}

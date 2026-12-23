import { createHmac } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { LEARNER_GITHUB_ID, stubEnv } from "../../../../../tests/support/env";
import { browserCookies } from "../../../../../tests/support/next-headers";
import { FakeGitHub, writeVault } from "../../../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../../../tests/support/next-headers"));

const secret = "s".repeat(32);
const lessonId = "how-queues-work";

beforeEach(() => {
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
});

/** Loads the app afresh, with a learner who is logged in. */
async function logIn(env: Record<string, string>) {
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

async function show(): Promise<string> {
  const { default: LessonPage } = await import("./page");
  const page = await LessonPage({ params: Promise.resolve({ id: lessonId }), searchParams: Promise.resolve({}) });
  return renderToStaticMarkup(page).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

test("a lesson with a mistake says that its file needs a fix", async () => {
  await logIn({ VAULT_FOLDER: await writeVault({ [`Lessons/${lessonId}/lesson.md`]: "oops" }) });
  expect(await show()).toContain("Its file in the vault needs a fix.");
});

test("when the vault cannot be read, the lesson's file is not blamed", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const github = new FakeGitHub({});
  github.failure = { match: "", respond: () => new Response("", { status: 500 }) };
  vi.stubGlobal("fetch", github.fetch);
  await logIn({
    VAULT_FOLDER: "",
    VAULT_REPOSITORY: "someone/vault",
    VAULT_READ_TOKEN: FakeGitHub.token,
    VAULT_WEBHOOK_SECRET: secret,
  });
  const text = await show();
  expect(text).toContain("The vault could not be read");
  expect(text).not.toContain("needs a fix");
});

test("a place with a text that is far too long is refused", async () => {
  await logIn({});
  const { savePlace } = await import("./actions");
  const step = { index: 1, title: "Spaces count", isSeen: true };
  const long = "x".repeat(100_000);
  await expect(savePlace({ lessonId: long, step, isOpening: false })).rejects.toThrow("Too big");
  await expect(savePlace({ lessonId, step: { ...step, title: long }, isOpening: false })).rejects.toThrow("Too big");
  await expect(savePlace({ lessonId, step, isOpening: false })).resolves.toBeUndefined();
});

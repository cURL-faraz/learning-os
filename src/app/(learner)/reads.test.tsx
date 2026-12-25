import { PGlite } from "@electric-sql/pglite";
import type * as ReactModule from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { logIn } from "../../../tests/support/log-in";
import { browserCookies } from "../../../tests/support/next-headers";
import { writeVault } from "../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../tests/support/next-headers"));
vi.mock("next/font/local", () => ({ default: () => ({ className: "hand" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

/** Stands for one request: outside of a server, React's own cache keeps nothing. */
const request = vi.hoisted(() => ({ kept: new Map<unknown, Map<unknown, unknown>>() }));
vi.mock("react", async (original) => {
  const react = await original<typeof ReactModule>();
  const cache = <Result,>(work: (key?: unknown) => Result) => (key?: unknown): Result => {
    const kept = request.kept.get(work) ?? new Map<unknown, unknown>();
    request.kept.set(work, kept);
    if (!kept.has(key)) kept.set(key, work(key));
    return kept.get(key) as Result;
  };
  return { ...react, cache };
});

beforeEach(() => {
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
  browserCookies.clear();
});

const node = { id: "a", title: "A", lesson: "a", depth: "job-ready", minutes: 10, difficulty: 1 };
const question = (id: string) => `\`\`\`los:question\nid: ${id}\nkind: single\nprompt: P\noptions: [this, that]\nanswer: this\nexplanation: E\nnodes: [a]\n\`\`\`\n`;
const vault = {
  "Roadmaps/r.yaml": JSON.stringify({ id: "r", title: "R", layers: [{ id: "l", title: "L", nodes: [node] }] }),
  "Lessons/a/lesson.md": `---\nid: a\ntitle: A\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\n${["q1", "q2", "q3"].map(question).join("\n")}`,
};

/** Every table that is read for a page, as often as it is read. */
async function readsOf(page: () => Promise<{ default: () => Promise<React.ReactNode> }>): Promise<string[]> {
  const { default: Page } = await page();
  renderToStaticMarkup(await Page());
  request.kept.clear();
  const query = vi.spyOn(PGlite.prototype, "query");
  renderToStaticMarkup(await Page());
  const reads = query.mock.calls.map(([text]) => / from "(\w+)"/.exec(text)?.[1] ?? text);
  query.mockRestore();
  return reads.sort();
}

const pages = [["Today", () => import("./page")], ["Stats", () => import("./stats/page")]] as const;
test.each(pages.flatMap(([name, page]) => [[name, "a done lesson", page], [name, "no done lesson", page]] as const))("%s reads each thing once, with %s", async (_, lessons, page) => {
  await logIn({ VAULT_FOLDER: await writeVault(vault) });
  const { getDb, lessonProgress, questionAnswer, quiz, interview } = await import("@/db");
  const db = await getDb();
  const long = new Date("2026-01-01");
  await db.insert(lessonProgress).values({ learnerId: "me", lessonId: "a", trail: ["One"], doneAt: lessons === "a done lesson" ? long : null });
  await db.insert(questionAnswer).values({ learnerId: "me", lessonId: "a", questionId: "q1", nodeIds: ["a"], response: ["this"], result: "got-it", answeredAt: long });
  const asked = [{ lessonId: "a", question: { id: "2026-01-01-1", kind: "single", prompt: "P", options: ["this", "that"], answer: "this", explanation: "E", nodes: ["a"] } }];
  await db.insert(quiz).values({ learnerId: "me", origin: "exchange", day: "2026-01-01", title: "T", questions: asked, openedAt: long, finishedAt: long });
  await db.insert(interview).values({ learnerId: "me", minutes: 10, questions: asked, beganAt: long });
  const reads = await readsOf(page);
  const mine = reads.filter((table) => !["learner", "login_session", "login_account"].includes(table));
  expect(mine).toEqual([...new Set(mine)]);
});

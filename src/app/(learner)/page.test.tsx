import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { logIn } from "../../../tests/support/log-in";
import { browserCookies } from "../../../tests/support/next-headers";
import { writeVault } from "../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../tests/support/next-headers"));
vi.mock("next/font/local", () => ({ default: () => ({ className: "hand" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

beforeEach(() => {
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
  browserCookies.clear();
});

const DAY = 86_400_000;
const question = (index: number, kind: "single" | "short") => `\`\`\`los:question\nid: q${index}\nkind: ${kind}\nprompt: Prompt ${index}.\n${kind === "single" ? "options: [this, that]\n" : ""}answer: this\nexplanation: E\nnodes: []\n\`\`\`\n`;
const roadmap = (lessons: string[], nextDepth: "job-ready" | "deep" = "job-ready") =>
  JSON.stringify({ id: "r", title: "R", layers: [{ id: "l", title: "L", nodes: lessons.map((lesson, index) => ({ id: lesson, title: lesson, lesson, depth: index ? nextDepth : "job-ready", minutes: 10, difficulty: 1 })) }] });
const lesson = (id: string, body: string) => `---\nid: ${id}\ntitle: Lesson ${id}\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\nText.\n\n${body}`;

interface Options {
  hasNext?: boolean;
  nextDepth?: "job-ready" | "deep";
  minutes?: number | null;
  kind?: "single" | "short";
}

/** A learner with one done lesson of so many questions, each Got it so many days ago, and maybe a new lesson. */
async function start(questions: number, daysAgo: number, { hasNext = false, nextDepth = "job-ready", minutes = null, kind = "single" }: Options = {}) {
  await logIn({
    VAULT_FOLDER: await writeVault({
      "Roadmaps/r.yaml": roadmap(hasNext ? ["a", "b"] : ["a"], nextDepth),
      "Lessons/a/lesson.md": lesson("a", Array.from({ length: questions }, (_, index) => question(index, kind)).join("\n")),
      ...(hasNext && { "Lessons/b/lesson.md": lesson("b", "") }),
    }),
  });
  const { getDb, learnerChoice, lessonProgress, questionAnswer } = await import("@/db");
  const db = await getDb();
  const answeredAt = new Date(Date.now() - daysAgo * DAY);
  await db.insert(lessonProgress).values({ learnerId: "me", lessonId: "a", trail: ["One"], doneAt: answeredAt });
  if (minutes) await db.insert(learnerChoice).values({ learnerId: "me", minutes, minutesDay: new Date().toISOString().slice(0, 10) });
  const answer = (questionId: string, result: "got-it" | "not-yet", at = answeredAt) =>
    db.insert(questionAnswer).values({ learnerId: "me", lessonId: "a", questionId, nodeIds: [], response: [result === "got-it" ? "this" : "that"], result, answeredAt: at });
  for (let index = 0; index < questions; index++) await answer(`q${index}`, "got-it");
  return { answer };
}

const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replaceAll(" ,", ",");
async function show(screen: "today" | "review"): Promise<string> {
  const { default: Page } = await (screen === "today" ? import("./page") : import("./review/page"));
  return textOf(renderToStaticMarkup(await Page()));
}

test("with all lessons done and nothing due, Today says when the next question comes", async () => {
  await start(3, 0);
  const today = await show("today");
  expect(today).toContain("You finished your roadmap");
  expect(today).toMatch(/The next question comes back on \w+\./);
  expect(today).not.toContain("To review");
  expect(await show("review")).toContain("Nothing to review");
});

test("with all lessons done, what is due is the main thing on Today, and called nothing worse than due", async () => {
  await start(3, 5);
  const today = await show("today");
  expect(today).toContain("Time to review 3 questions, about 3 minutes");
  expect(today).not.toMatch(/You finished|weak|wrong|late|overdue/i);
  expect(today).not.toContain("To review");
  expect(await show("review")).toContain("3 questions to review.");
});

test("while a lesson is next, that stays the main thing, and what is due is one quiet line", async () => {
  await start(3, 5, { hasNext: true, minutes: 25 });
  const today = await show("today");
  expect(today).toContain("Lesson b");
  expect(today).not.toContain("Time to review");
  // How many wait, but no time on top of the lesson's.
  expect(today).toMatch(/To review 3 questions Go to Review/);
  await start(30, 21, { hasNext: true, minutes: 10 });
  expect(await show("today")).toMatch(/To review More than 10 questions Go to Review/);
});

test("after three weeks away, a small portion is all there is to see", async () => {
  await start(47, 21);
  const today = await show("today");
  expect(today).toContain("10 questions, about 10 minutes");
  const review = await show("review");
  expect(review).toContain("10 questions for now.");
  expect(review.match(/Prompt \d+/g)).toHaveLength(10);
  expect(review).toContain("Go on");
  for (const screen of [today, review]) expect(screen).not.toMatch(/47|37/);
});

test("it asks for the time only when the answer changes what is proposed, and Review proposes the same", async () => {
  await start(8, 21, { kind: "short" });
  const today = await show("today");
  expect(today).toContain("How much time do you have?");
  expect(today).toMatch(/To review 8 questions Go to Review/);
  await start(8, 21, { kind: "short", minutes: 10 });
  expect(await show("today")).toContain("5 questions, about 10 minutes");
  expect(await show("review")).toContain("5 questions for now.");
});

const calm = "Done for today";

test("once today's portion is done, Today is calm and says that the rest waits, and Review still has it", async () => {
  const { answer } = await start(34, 21, { minutes: 25 });
  for (let index = 0; index < 3; index++) await answer(`q${index}`, "got-it", new Date());
  // Only what is left of the portion, not a new one.
  expect(await show("today")).toContain("Time to review 7 questions, about 7 minutes");
  expect(await show("review")).toContain("7 questions for now.");
  for (let index = 3; index < 10; index++) await answer(`q${index}`, "got-it", new Date());
  const today = await show("today");
  expect(today).toContain(calm);
  expect(today).toContain("What is left to review can wait.");
  expect(today).toMatch(/To review More than 10 questions Go to Review/);
  expect(today).not.toMatch(/Time to review|up to date|You finished|comes back|24/);
  expect(await show("review")).toContain("10 questions for now.");
});

test("a longer time offers more again, but never more than the portion", async () => {
  const { answer } = await start(12, 21, { kind: "short", minutes: 10 });
  for (let index = 0; index < 5; index++) await answer(`q${index}`, "got-it", new Date());
  const today = await show("today");
  expect(today).toContain(calm);
  expect(today).toContain("Change time");
  const { getDb, learnerChoice } = await import("@/db");
  await (await getDb()).update(learnerChoice).set({ minutes: 25 });
  expect(await show("today")).toContain("Time to review 5 questions, about 10 minutes");
});

test("what was answered today stays to review, but is not the main thing", async () => {
  const { answer } = await start(1, 5);
  await answer("q0", "not-yet", new Date());
  const today = await show("today");
  expect(today).toContain(calm);
  expect(today).toMatch(/To review 1 question Go to Review/);
  expect(await show("review")).toContain("1 question to review.");
  // Next to what is due, it is the last on Review, and in the quiet row.
  const { answer: answerNext } = await start(3, 5);
  await answerNext("q0", "not-yet", new Date());
  expect(await show("today")).toMatch(/Time to review 2 questions.*To review 1 question Go to Review/);
  expect((await show("review")).match(/Prompt \d+/g)).toEqual(["Prompt 1", "Prompt 2"]);
});

test("with an open Deep lesson, what is due still comes first, and Deep is one press away", async () => {
  await start(3, 5, { hasNext: true, nextDepth: "deep" });
  const today = await show("today");
  expect(today).toContain("Time to review 3 questions");
  expect(today).toContain("Go on with Deep");
});

test("what was missed comes before what is only due", async () => {
  const { answer } = await start(12, 5);
  await answer("q11", "not-yet", new Date(Date.now() - DAY));
  expect((await show("review")).match(/Prompt \d+/g)?.[0]).toBe("Prompt 11");
});

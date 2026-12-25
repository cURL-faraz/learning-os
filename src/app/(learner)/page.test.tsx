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
  /** After the questions. */
  more?: string;
}

/** A learner with one done lesson of so many questions, each Got it so many days ago, and maybe a new lesson. */
async function start(questions: number, daysAgo: number, { hasNext = false, nextDepth = "job-ready", minutes = null, kind = "single", more = "" }: Options = {}) {
  await logIn({
    VAULT_FOLDER: await writeVault({
      "Roadmaps/r.yaml": roadmap(hasNext ? ["a", "b"] : ["a"], nextDepth),
      "Lessons/a/lesson.md": lesson("a", Array.from({ length: questions }, (_, index) => question(index, kind)).join("\n") + more),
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
async function show(screen: "today" | "review" | "stats"): Promise<string> {
  const { default: Page } = await (screen === "today" ? import("./page") : screen === "stats" ? import("./stats/page") : import("./review/page"));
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

const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
/** A quiz with these results so far, of so many single questions about lesson a. */
async function addQuiz(questions: number, results: ("got-it" | "not-yet")[] = [], ago = 0) {
  const { getDb, questionAnswer, quiz } = await import("@/db");
  const day = daysAgo(ago).toISOString().slice(0, 10);
  const asked = Array.from({ length: questions }, (_, index) => ({ lessonId: "a", question: { id: `${day}-${index + 1}`, kind: "single", prompt: `Quiz prompt ${index}.`, options: ["this", "that"], answer: "this", explanation: "E", nodes: [] } }));
  const db = await getDb();
  const at = daysAgo(ago);
  const [row] = await db.insert(quiz).values({ learnerId: "me", origin: "exchange", day, title: "A quiz", questions: asked, openedAt: results.length ? at : null, finishedAt: results.length === questions ? at : null }).returning();
  const answer = (index: number, result: "got-it" | "not-yet", answeredAt: Date, quizId: string | null = null) =>
    db.insert(questionAnswer).values({ learnerId: "me", quizId, lessonId: "a", questionId: `${day}-${index + 1}`, nodeIds: [], response: [result === "got-it" ? "this" : "that"], result, answeredAt });
  for (const [index, result] of results.entries()) await answer(index, result, at, row?.id);
  return { answer };
}

test("questions from a quiz are in the same portion, order and count as those of lessons", async () => {
  await start(6, 5);
  const { answer } = await addQuiz(8, ["got-it", "got-it", "got-it", "got-it", "got-it", "got-it", "got-it", "not-yet"], 9);
  expect(await show("today")).toContain("10 questions, about 10 minutes");
  const review = await show("review");
  expect(review).toContain("10 questions for now.");
  expect(review.match(/Quiz prompt \d|Prompt \d+/g)?.[0]).toBe("Quiz prompt 7");
  // Answered again, they are a part of today's portion.
  for (let index = 0; index < 8; index++) await answer(index, "got-it", new Date());
  expect(await show("today")).toContain("Time to review 2 questions, about 2 minutes");
  await start(6, 5, { hasNext: true, minutes: 25 });
  await addQuiz(8, Array.from({ length: 8 }, () => "got-it" as const), 9);
  expect(await show("today")).toMatch(/To review More than 10 questions Go to Review/);
});

test("with all lessons done there is one main thing: the review, then the quiz that waits, then nothing", async () => {
  const { answer } = await start(1, 5);
  await addQuiz(3);
  let today = await show("today");
  expect(today).toContain("Time to review 1 question");
  expect(today).toMatch(/Quiz 3 questions Take the quiz/);
  expect(today).not.toContain("A quiz is waiting");
  await answer("q0", "not-yet", new Date());
  today = await show("today");
  expect(today).toMatch(/A quiz is waiting 3 questions .* Take the quiz/);
  expect(today.match(/Take the quiz/g)).toHaveLength(1);
  expect(today).not.toMatch(/Done for today|Time to review/);
  // Beside a lesson it stays quiet.
  await start(1, 5, { hasNext: true, minutes: 25 });
  await addQuiz(3);
  today = await show("today");
  expect(today).toContain("Lesson b");
  expect(today).toMatch(/Quiz 3 questions Take the quiz/);
  expect(today).not.toContain("A quiz is waiting");
});

/** The words after everything else on Today, and where its links about quizzes and interviews lead. */
async function showWayIn() {
  const { default: Page } = await import("./page");
  const html = renderToStaticMarkup(await Page());
  const ways = [...html.matchAll(/href="(\/(?:quiz|interview)[^"]*)"/g)].map(([, href]) => href);
  return { today: textOf(html), ways, rows: (html.match(/aria-labelledby="(?:quiz|way-in)"/g) ?? []).length };
}
/** One of 10 minutes that began so many minutes ago, with its one question not answered. */
async function addInterview(minutesAgo = 0): Promise<string> {
  const { getDb, interview } = await import("@/db");
  const questions = [{ lessonId: "a", question: { id: "q0", kind: "single", prompt: "Prompt 0.", options: ["this", "that"], answer: "this", explanation: "E", nodes: [] } }];
  const [row] = await (await getDb()).insert(interview).values({ learnerId: "me", minutes: 10, beganAt: new Date(Date.now() - minutesAgo * 60_000), questions }).returning({ id: interview.id });
  return row?.id ?? "";
}
const hasPlain = (today: string) => today.includes("Quiz and mock interview");

test("Today always has one way to the quiz, with words that are true, and none while nothing is done and nothing waits", async () => {
  await start(2, 0, { hasNext: true, minutes: 25 });
  // Too few questions for a quiz.
  let shown = await showWayIn();
  expect(shown.today).toContain("Quiz and mock interview");
  expect(shown.today).not.toMatch(/The app can|Take the quiz/);
  expect(shown.ways).toEqual(["/quiz"]);
  // Enough of them.
  await start(3, 5, { hasNext: true, minutes: 25 });
  shown = await showWayIn();
  expect(shown.today).toContain("Quiz and mock interview The app can make a quiz of 3 questions Go to the quiz");
  expect(shown.ways).toEqual(["/quiz"]);
  // One waits.
  await addQuiz(3);
  shown = await showWayIn();
  expect(shown.today).toContain("Quiz 3 questions Take the quiz");
  expect(shown).toMatchObject({ ways: ["/quiz"], rows: 1 });
  expect(hasPlain(shown.today)).toBe(false);
  // An interview, too: both in one row.
  const { getDb, interview, lessonProgress, quiz } = await import("@/db");
  const db = await getDb();
  const id = await addInterview();
  shown = await showWayIn();
  expect(shown.today).toContain("Quiz and mock interview Your mock interview is running Go on Take the quiz");
  expect(shown).toMatchObject({ ways: [`/interview/${id}`, "/quiz"], rows: 1 });
  await db.delete(quiz);
  shown = await showWayIn();
  expect(shown.today).toContain("Your mock interview is running Go on Go to the quiz");
  expect(shown).toMatchObject({ ways: [`/interview/${id}`, "/quiz"], rows: 1 });
  // Nothing is done yet.
  await db.delete(interview);
  await db.update(lessonProgress).set({ doneAt: null });
  expect((await showWayIn()).ways).toEqual([]);
  // What waits is not hidden.
  await addQuiz(3);
  expect(await showWayIn()).toMatchObject({ ways: ["/quiz"], rows: 1 });
  await db.delete(quiz);
  const open = await addInterview();
  expect((await showWayIn()).ways).toEqual([`/interview/${open}`, "/quiz"]);
});

test("without a done lesson there is a way to the quiz as soon as the app can make one from earlier quizzes", async () => {
  await start(3, 5, { hasNext: true, minutes: 25 });
  const { getDb, lessonProgress, quiz } = await import("@/db");
  const db = await getDb();
  await db.update(lessonProgress).set({ doneAt: null });
  expect((await showWayIn()).ways).toEqual([]);
  await addQuiz(3);
  // Finished some days ago.
  const long = new Date(Date.now() - 5 * DAY);
  await db.update(quiz).set({ day: long.toISOString().slice(0, 10), openedAt: long, finishedAt: long });
  const shown = await showWayIn();
  expect(shown.today).toContain("Quiz and mock interview The app can make a quiz of 3 questions Go to the quiz");
  expect(shown).toMatchObject({ ways: ["/quiz"], rows: 1 });
  // One was finished today.
  await db.update(quiz).set({ finishedAt: new Date() });
  expect((await showWayIn()).ways).toEqual(["/quiz"]);
});

test("when the quiz is the main thing, no row says it again, and an interview still has its own", async () => {
  await start(3, 0);
  await addQuiz(3);
  let shown = await showWayIn();
  expect(shown.today).toContain("A quiz is waiting");
  expect(shown).toMatchObject({ ways: ["/quiz"], rows: 1 });
  expect(hasPlain(shown.today)).toBe(false);
  await addInterview(11);
  shown = await showWayIn();
  expect(shown.today).toContain("Mock interview Time is up. You can finish the answer you were at Finish it");
  expect(shown.ways).toHaveLength(2);
});

test("with an interview that is not finished, Today does not say that all is done", async () => {
  const { answer } = await start(1, 5);
  await answer("q0", "not-yet", new Date());
  expect(await show("today")).toContain(calm);
  await addInterview();
  const today = await show("today");
  expect(today).not.toContain(calm);
  expect(today).toContain("Enough review for today");
});

test("an interview of an earlier day that is compared today leaves Today calm, and its questions wait on Review", async () => {
  await start(3, 5);
  const id = await addInterview();
  const { getDb, interview, questionAnswer } = await import("@/db");
  const db = await getDb();
  // It asked all three.
  await db.update(interview).set({ finishedAt: new Date(), endedAt: new Date() });
  const given = new Date(Date.now() - DAY);
  const compared = (comparedAt: Date | null) => ["q0", "q1", "q2"].map((questionId) => ({ learnerId: "me", lessonId: "a", questionId, interviewId: id, nodeIds: [], response: ["that"], result: "not-yet" as const, answeredAt: given, comparedAt }));
  await db.insert(questionAnswer).values(compared(new Date()));
  const today = await show("today");
  expect(today).toContain(calm);
  expect(today).not.toMatch(/Time to review|The app can make/);
  expect(today).toMatch(/To review 3 questions Go to Review/);
  // On another day they are the main thing again.
  await db.update(questionAnswer).set({ comparedAt: null });
  expect(await show("today")).toContain("Time to review 3 questions");
});

test("a done lesson that is gone from the vault still leaves the way to the quiz", async () => {
  await start(1, 0, { hasNext: true, minutes: 25 });
  const { getDb, lessonProgress } = await import("@/db");
  await (await getDb()).update(lessonProgress).set({ lessonId: "gone" });
  expect((await showWayIn()).ways).toEqual(["/quiz"]);
});

const exercise = "\n```los:exercise\nid: e1\ntitle: T\nprompt: P\nstarter: a = 1\ntests:\n  - name: t\n    code: assert a\nsolution: a = 2\n```\n";
async function skipExercise() {
  const { getDb, skippedExercise } = await import("@/db");
  await (await getDb()).insert(skippedExercise).values({ learnerId: "me", lessonId: "a", exerciseId: "e1" });
}
const portionDone = async () => {
  const { answer } = await start(12, 21);
  for (let index = 0; index < 10; index++) await answer(`q${index}`, "got-it", new Date());
};

test.each<[state: string, prepare: () => Promise<unknown>, today: RegExp, stats: RegExp, review: RegExp]>([
  ["a review and a quiz wait", async () => { await start(3, 5); await addQuiz(3); }, /Time to review 3 questions.*Quiz 3 questions Take the quiz/, /Some questions are ready to be answered again\. Go to Review/, /3 questions to review\./],
  ["only a quiz waits", async () => { await start(3, 0); await addQuiz(3); }, /A quiz is waiting 3 questions/, /A quiz is waiting\. Take the quiz/, /Nothing to review/],
  ["a quiz is half done", async () => { await start(3, 0); await addQuiz(3, ["got-it"]); }, /A quiz is waiting 2 of 3 questions left.*Go on/, /You are in the middle of a quiz\. Go on/, /Nothing to review/],
  ["an interview is half done", async () => { await start(3, 0); await addInterview(); }, /You finished your roadmap.*Your mock interview is running Go on/, /Your mock interview is running\. Go on/, /Nothing to review/],
  ["today's portion is done", portionDone, /Done for today.*What is left to review can wait\./, /That is enough review for today\. What is left can wait\./, /2 questions to review\./],
  ["today's portion is done and a quiz waits", async () => { await portionDone(); await addQuiz(3); }, /A quiz is waiting 3 questions/, /A quiz is waiting\. Take the quiz/, /2 questions to review\./],
  ["only an exercise is left", async () => { await start(3, 0, { more: exercise }); await skipExercise(); }, /You finished your roadmap.*To review 1 exercise Go to Review/, /An exercise is waiting on Review\. Go to Review/, /1 exercise to review\./],
  ["everything is done", () => start(3, 0), /You finished your roadmap.*The next question comes back/, /You have begun\. With more answers you see here what holds\. Go to Today/, /Nothing to review/],
])("Today, Stats and Review say the same when %s", async (_, prepare, today, stats, review) => {
  await prepare();
  expect(await show("today")).toMatch(today);
  expect(await show("stats")).toMatch(stats);
  expect(await show("review")).toMatch(review);
});

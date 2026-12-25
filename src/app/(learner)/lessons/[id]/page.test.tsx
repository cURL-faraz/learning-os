import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { logIn } from "../../../../../tests/support/log-in";
import { browserCookies } from "../../../../../tests/support/next-headers";
import { FakeGitHub, writeVault } from "../../../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../../../tests/support/next-headers"));
vi.mock("next/font/local", () => ({ default: () => ({ className: "hand" }) }));

const secret = "s".repeat(32);
const lessonId = "how-queues-work";
/** The standing of a question without an answer. */
const nothing = { state: "left", result: null, isToReview: false };

beforeEach(() => {
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
});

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
  await expect(savePlace({ lessonId, step, isOpening: false })).resolves.toEqual({
    isDone: false,
    isEndSeen: false,
    exercises: { "take-next": { state: "left", isToReview: false } },
    questions: { "queue-order": nothing, "queue-examples": nothing, "queue-fair": nothing },
  });
});

test("the page gets no answer before the learner gave one", async () => {
  await logIn({});
  const { getLesson } = await import("@/content");
  const { getLessonProgress } = await import("@/progress");
  const { viewLesson } = await import("./lesson-view");
  const { saveAnswer, showModelAnswer } = await import("./actions");
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new Error("The fixture lesson is gone.");
  const view = async () => viewLesson(lesson, (await getLessonProgress("me", lesson)).questions);
  const explanations = ["first in, first out", "two spaces in front", "joining order decides"];

  const before = JSON.stringify(await view());
  for (const secret of [...explanations, "Nobody can be overtaken"]) expect(before).not.toContain(secret);
  expect(await showModelAnswer({ lessonId, questionId: "queue-fair" })).toContain("Nobody can be overtaken");
  expect(await showModelAnswer({ lessonId, questionId: "queue-order" })).toBeNull();

  const response = ["The one who came last"];
  const saved = await saveAnswer({ lessonId, questionId: "queue-order", response });
  const feedback = saved?.feedback;
  expect(feedback).toEqual({
    result: "not-yet",
    answer: ["The one who came first"],
    explanation: "A queue is first in, first out.",
  });
  expect(saved?.standing.questions["queue-order"]).toEqual({ state: "answered", result: "not-yet", isToReview: true });
  const questions = (await view()).steps.flatMap(({ core }) => core.flatMap((part) => (part.kind === "question" ? part.question : [])));
  expect(questions.map(({ earlier }) => earlier)).toEqual([{ response, feedback }, null, null]);
});

test("the last answer makes the lesson done, once the exercise passed or was skipped", async () => {
  await logIn({});
  const { saveAnswer, saveAttempt, savePlace, saveSkip, saveSolutionOpened } = await import("./actions");
  const exerciseId = "take-next";
  const step = { index: 4, title: "Check yourself", isSeen: true };
  await savePlace({ lessonId, step, isOpening: false });
  expect(await saveAttempt({ lessonId, exerciseId, passed: false, durationMs: 12.5 })).toMatchObject({
    exercises: { [exerciseId]: { state: "left", isToReview: false } },
  });
  expect(await saveSolutionOpened({ lessonId, exerciseId })).toMatchObject({
    isDone: false,
    exercises: { [exerciseId]: { state: "left", isToReview: true } },
  });
  await saveAnswer({ lessonId, questionId: "queue-order", response: ["The one who came first"] });
  await saveAnswer({ lessonId, questionId: "queue-examples", response: ["queue"] });
  expect(await saveSkip({ lessonId, exerciseId })).toMatchObject({ isDone: false });
  const last = await saveAnswer({ lessonId, questionId: "queue-fair", response: ["mine"], selfRating: "partly" });
  const done = {
    isDone: true,
    isEndSeen: true,
    exercises: { [exerciseId]: { state: "skipped", isToReview: true } },
    questions: {
      "queue-order": { state: "answered", result: "got-it", isToReview: false },
      "queue-examples": { state: "answered", result: "not-yet", isToReview: true },
      "queue-fair": { state: "answered", result: "partly", isToReview: true },
    },
  };
  expect(last?.standing).toEqual(done);
  // The panel reports it again after a reload.
  expect(await saveSolutionOpened({ lessonId, exerciseId })).toEqual(done);
});

test("in a done lesson, a question that is due again is to review as well", async () => {
  await logIn({});
  const { saveAnswer } = await import("./actions");
  const { getDb, questionAnswer } = await import("@/db");
  const past = { learnerId: "me", lessonId, nodeIds: [], response: ["The one who came first"], result: "got-it" as const, answeredAt: new Date("2026-01-01") };
  await (await getDb()).insert(questionAnswer).values({ ...past, questionId: "queue-order" });
  const standing = async (questionId: string, response: string[]) => (await saveAnswer({ lessonId, questionId, response }))?.standing.questions["queue-order"];
  expect(await standing("queue-examples", ["queue"])).toEqual({ state: "answered", result: "got-it", isToReview: true });
  expect(await standing("queue-order", ["The one who came first"])).toEqual({ state: "answered", result: "got-it", isToReview: false });
});

test("an answer that was saved is never called lost, also when what comes after it fails", async () => {
  await logIn({});
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { saveAnswer } = await import("./actions");
  const { getDb, questionAnswer } = await import("@/db");
  const db = await getDb();
  const select = db.select.bind(db) as (fields?: object) => unknown;
  // Only the query for the schedule reads exactly these.
  vi.spyOn(db, "select").mockImplementation(((fields?: object) => {
    if (Object.keys(fields ?? {}).join() === "questionId,nodeIds,result,answeredAt,comparedAt") throw new Error("The connection is gone.");
    return select(fields);
  }) as typeof db.select);
  const saved = await saveAnswer({ lessonId, questionId: "queue-order", response: ["The one who came last"] });
  expect(saved).toMatchObject({ feedback: { result: "not-yet" }, standing: { questions: { "queue-order": { isToReview: true } } } });
  expect(said).toHaveBeenCalledTimes(1);
  vi.restoreAllMocks();
  expect(await db.select().from(questionAnswer)).toHaveLength(1);
});

test("Review gives neither an earlier answer nor its feedback", async () => {
  await logIn({});
  const { saveAnswer, saveSolutionOpened } = await import("./actions");
  const { default: ReviewPage } = await import("../../review/page");
  const page = async () => JSON.stringify((await ReviewPage()).props);
  expect(await page()).toContain('"lessons":[]');

  await saveAnswer({ lessonId, questionId: "queue-order", response: ["The one who came last"] });
  await saveAnswer({ lessonId, questionId: "queue-examples", response: ["wait", "  go"] });
  await saveAnswer({ lessonId, questionId: "queue-fair", response: ["My own words"], selfRating: "partly" });
  await saveSolutionOpened({ lessonId, exerciseId: "take-next" });
  const props = await page();
  for (const shown of ["Who leaves first?", "Why does a queue feel fair?", '"step":4']) expect(props).toContain(shown);
  expect(props).not.toContain("exactly four characters");
  for (const secret of ["My own words", "partly", "not-yet", "first in, first out", "Nobody can be overtaken", "joining order", "items[0]"]) {
    expect(props).not.toContain(secret);
  }
  const { children } = (await ReviewPage()).props as { children: { props: unknown }[] };
  const { lessons } = children[0]?.props as { lessons: { questions: { earlier: unknown }[] }[] };
  expect(lessons.flatMap(({ questions }) => questions.map(({ earlier }) => earlier))).toEqual([null, null]);
});

test("what the lesson no longer has gives null, so the page can say that the lesson changed", async () => {
  await logIn({});
  const { saveAnswer, saveAttempt, savePlace, saveSkip, saveSolutionOpened, showAttempts, showModelAnswer } = await import("./actions");
  const step = { index: 0, title: "a", isSeen: true };
  expect(await savePlace({ lessonId: "gone", step, isOpening: false })).toBeNull();
  expect(await saveAnswer({ lessonId, questionId: "gone", response: ["a"] })).toBeNull();
  expect(await saveAnswer({ lessonId, questionId: "queue-order", response: ["An option that is gone"] })).toBeNull();
  // It was a question with options when the page was opened.
  expect(await saveAnswer({ lessonId, questionId: "queue-fair", response: ["a"] })).toBeNull();
  expect(await showModelAnswer({ lessonId, questionId: "gone" })).toBeNull();
  expect(await saveAttempt({ lessonId, exerciseId: "gone", passed: true, durationMs: 1 })).toBeNull();
  expect(await saveSolutionOpened({ lessonId, exerciseId: "gone" })).toBeNull();
  expect(await saveSkip({ lessonId, exerciseId: "gone" })).toBeNull();
  expect(await showAttempts({ lessonId, exerciseId: "gone" })).toBeNull();
});

test("answers and attempts that make no sense are refused", async () => {
  await logIn({});
  const { saveAnswer, saveAttempt, saveSkip, showAttempts } = await import("./actions");
  const long = "x".repeat(100_000);
  const questionId = "queue-fair";
  await expect(saveAnswer({ lessonId, questionId, response: [long], selfRating: "partly" })).rejects.toThrow("Too big");
  await expect(saveAttempt({ lessonId, exerciseId: "take-next", passed: true, durationMs: -1 })).rejects.toThrow("Too small");
  const attempt = { lessonId, exerciseId: "take-next", passed: true, durationMs: 1 };
  await expect(saveAttempt({ ...attempt, code: long })).rejects.toThrow("too_big");
  const results = { ending: "finished" as const, tests: [], lastStarted: null, problem: { message: long, line: null } };
  await expect(saveAttempt({ ...attempt, results })).rejects.toThrow("too_big");
  expect(await showAttempts({ lessonId, exerciseId: "take-next" })).toEqual({ attempts: [], hasMore: false });
  await expect(saveSkip({ lessonId, exerciseId: long })).rejects.toThrow("Too big");
});

test("nobody else can use the lesson's actions", async () => {
  await logIn({});
  browserCookies.clear();
  const actions = await import("./actions");
  const [exercise, question] = [{ lessonId, exerciseId: "take-next" }, { lessonId, questionId: "queue-fair" }];
  const calls = [
    () => actions.savePlace({ lessonId, step: { index: 0, title: "a", isSeen: true }, isOpening: false }),
    () => actions.showModelAnswer(question),
    () => actions.saveAnswer({ ...question, response: ["a"], selfRating: "partly" }),
    () => actions.saveAttempt({ ...exercise, passed: true, durationMs: 1 }),
    () => actions.showAttempts(exercise),
    () => actions.saveSolutionOpened(exercise),
    () => actions.saveSkip(exercise),
  ];
  for (const call of calls) await expect(call()).rejects.toThrow("NEXT_REDIRECT");
});

test("a board that is missing or broken gives its reason, and the rest of the step stays", async () => {
  await logIn({ VAULT_FOLDER: await writeVault({ "Boards/broken.light.svg": "<svg>" }) });
  const { parseLesson } = await import("@/content");
  const { viewLesson } = await import("./lesson-view");
  const header = "---\nid: sample\ntitle: T\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n";
  const step = (id: string) => `\n## ${id}\n\nText stays.\n\n\`\`\`los:board\nid: ${id}\n\`\`\`\n`;
  const { value } = parseLesson(header + step("not-there") + step("broken"), "Lessons/sample/lesson.md");
  if (!value) throw new Error("The sample lesson has a mistake.");
  const { steps } = await viewLesson(value, new Map());
  expect(steps.map(({ core }) => core)).toEqual([
    [{ kind: "text", html: expect.stringContaining("Text stays.") as string }, { kind: "board", result: { ok: false, reason: 'The vault has no board "not-there".' } }],
    [{ kind: "text", html: expect.stringContaining("Text stays.") as string }, { kind: "board", result: { ok: false, reason: expect.any(String) as string } }],
  ]);
});

const parked = { lessonId, id: "3f0c1f0a-6f0e-4d0c-9d59-0a4b1c2d3e4f", stepTitle: "Spaces count", quote: "", before: "", after: "", question: "Why?" };

test("without a chat, nothing offers to ask, and asking still parks the question", async () => {
  await logIn({ ASK_TELEGRAM_CHAT: "" });
  const { parkQuestion } = await import("../../parked/actions");
  expect(await parkQuestion({ ...parked, ask: true })).toEqual({ ref: expect.stringMatching(/^q[a-z\d]{5}$/) as string, handoff: null });
  const { default: ReviewPage } = await import("../../review/page");
  expect(JSON.stringify((await ReviewPage()).props)).toContain('"askName":null');
  const { ParkedCard } = await import("../../parked/parked-card");
  const question = { ...parked, ref: "q7f3a2", step: 0, range: null, ownAnswer: null, answer: null };
  const text = renderToStaticMarkup(<ParkedCard question={question} askName={null} onChange={vi.fn()} onSend={vi.fn()} />);
  expect(text).toContain("Why?");
  expect(text).toContain("Answer it myself");
  expect(text).not.toMatch(/Telegram|Ask/);
});

test("asking gives the link with the lesson and the step, also when the lesson is gone", async () => {
  await logIn({ ASK_TELEGRAM_CHAT: "sample_answers_bot" });
  const { getLesson } = await import("@/content");
  const lesson = await getLesson(lessonId);
  const { askQuestion, parkQuestion } = await import("../../parked/actions");
  const stepTitle = lesson?.steps[1]?.title ?? "";
  const { ref, handoff } = await parkQuestion({ ...parked, stepTitle, ask: true });
  expect(handoff?.text).toBe(`Why?\n\nLesson: ${lesson?.title ?? ""} (${lessonId})\nStep 2: ${stepTitle}\nref: ${ref}`);
  expect(await askQuestion({ id: parked.id })).toEqual(handoff);
  const gone = await parkQuestion({ ...parked, id: "4f0c1f0a-6f0e-4d0c-9d59-0a4b1c2d3e4f", lessonId: "gone", ask: true });
  expect(gone.handoff?.text).toContain("Lesson: gone (gone)\nStep: Spaces count");
});

test("a question that is empty or far too long is refused, and one that is gone gives null", async () => {
  await logIn({ ASK_TELEGRAM_CHAT: "sample_answers_bot" });
  const { answerQuestion, askQuestion, parkQuestion, rewordQuestion } = await import("../../parked/actions");
  await expect(parkQuestion({ ...parked, question: "  ", ask: false })).rejects.toThrow("Too small");
  await expect(parkQuestion({ ...parked, question: "x".repeat(1001), ask: false })).rejects.toThrow("Too big");
  await expect(parkQuestion({ ...parked, quote: "x".repeat(20_001), ask: false })).rejects.toThrow("Too big");
  expect(await askQuestion({ id: parked.id })).toBeNull();
  expect(await rewordQuestion({ id: parked.id, question: "How?", seen: "Why?" })).toEqual({ isSaved: false, now: null });
  expect(await answerQuestion({ id: parked.id, answer: "So", seen: null })).toEqual({ isSaved: false, now: null });
});

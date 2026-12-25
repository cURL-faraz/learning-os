import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { addDays } from "@/days";
import { logIn } from "../../../../tests/support/log-in";
import { browserCookies } from "../../../../tests/support/next-headers";
import { writeVault } from "../../../../tests/support/vault";

vi.mock("next/headers", () => import("../../../../tests/support/next-headers"));

beforeEach(() => {
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
  browserCookies.clear();
});

const today = new Date().toISOString().slice(0, 10);
const node = (id: string, lesson?: string) => ({ id, title: `Topic ${id}`, ...(lesson && { lesson }), depth: "job-ready", minutes: 10, difficulty: 1, requires: [] });
const roadmap = JSON.stringify({
  id: "r", title: "Sample path",
  layers: [{ id: "l1", title: "First layer", nodes: [node("a", "a"), node("b", "b")] }, { id: "l2", title: "Second layer", nodes: [node("c")] }],
});
const block = (id: string, topic = id.charAt(0)) => `\`\`\`los:question\nid: ${id}\nkind: single\nprompt: Prompt ${id}.\noptions: [this, that]\nanswer: this\nexplanation: E\nnodes: [${topic}]\n\`\`\`\n`;
const lesson = (id: string, body = block(`${id}1`)) => `---\nid: ${id}\ntitle: Lesson ${id}\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\n${body}`;
const vault = { "Roadmaps/r.yaml": roadmap, "Lessons/a/lesson.md": lesson("a"), "Lessons/b/lesson.md": lesson("b") };

const start = async (files: Record<string, string> = vault) => { await logIn({ VAULT_FOLDER: await writeVault(files) }); };

const results = { G: "got-it", P: "partly", N: "not-yet" } as const;
/** Saves answers written as "question result daysAgo", about the topic that the question's id starts with. */
async function answered(...given: string[]) {
  const { getDb, questionAnswer } = await import("@/db");
  await (await getDb()).insert(questionAnswer).values(given.map((text, index) => {
    const [questionId = "", result = "G", daysAgo = "0"] = text.split(" ");
    const topic = questionId.charAt(0);
    return { learnerId: "me", lessonId: topic, questionId, nodeIds: [topic], response: ["this"], result: results[result as "G"], answeredAt: new Date(Date.parse(`${addDays(today, -Number(daysAgo))}T00:00:00Z`) + index) };
  }));
}
async function done(...lessons: string[]) {
  const { getDb, lessonProgress } = await import("@/db");
  await (await getDb()).insert(lessonProgress).values(lessons.map((lessonId) => ({ learnerId: "me", lessonId, trail: ["One"], endTrail: ["One"], doneAt: new Date() })));
}

async function show(): Promise<{ text: string; html: string }> {
  const { default: Page } = await import("./page");
  const html = renderToStaticMarkup(await Page());
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ([,.])/g, "$1") };
}
const addresses = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(([, href]) => href);

test("with nothing yet it says what will be here, and leads to Today", async () => {
  await start();
  const { text, html } = await show();
  expect(text).toContain("It begins with your first lesson.");
  expect(addresses(html)).toEqual(["/"]);
  expect(text).not.toMatch(/\d/);
});

test("the weakest topic comes first, with its numbers, and leads to its questions", async () => {
  await start();
  await done("a", "b");
  await answered("b1 G 9", "b2 P 9", "b3 N 9", "a1 N 9", "a2 N 9", "a3 G 9", "a4 P 9");
  const { text, html } = await show();
  expect(text).toContain("“Lesson a” is worth another look.");
  expect(text).toMatch(/Weak Lesson a 1 Got it, 1 Partly and 2 Not yet in the last 4 answers.*Getting there Lesson b 1 Got it, 1 Partly and 1 Not yet in the last 3 answers/);
  expect(addresses(html)[0]).toBe("/review?topic=a#question-a1");
});

test("a weak topic without a question to review leads to its lesson", async () => {
  await start();
  await done("a");
  await answered("a2 N 1", "a3 N 1", "a4 N 1");
  expect(addresses((await show()).html)[0]).toBe("/lessons/a");
});

const two = { ...vault, "Lessons/a/lesson.md": lesson("a", ["a1", "a2", "a3"].map((id) => block(id)).join("\n")), "Lessons/b/lesson.md": lesson("b", ["b1", "b2", "b3"].map((id) => block(id)).join("\n")) };
const weak = ["a1 N 9", "a2 N 9", "a3 N 9", "b1 N 8", "b2 N 8", "b3 P 8"];

test("a topic whose questions were answered today makes place for the next one, then it is enough", async () => {
  await start(two);
  await done("a", "b");
  await answered(...weak);
  expect((await show()).text).toContain("“Lesson a” is worth another look.");
  await answered("a1 N", "a2 N");
  expect((await show()).text).toContain("“Lesson a” is worth another look.");
  await answered("a3 G");
  const next = await show();
  expect(next.text).toContain("“Lesson b” is worth another look.");
  // It is still weak, and its row no longer sends the learner back to the same questions.
  expect(next.html).toContain('href="/lessons/a"');
  expect(next.html).not.toContain("topic=a");
  await answered("b1 G", "b2 G", "b3 G");
  const enough = await show();
  expect(enough.text).toContain("That is enough review for today.");
  expect(addresses(enough.html)[0]).toBe("/");
});

test("when today's portion is done it is enough, also while questions of a weak topic wait", async () => {
  const ids = Array.from({ length: 12 }, (_, index) => `a${index + 1}`);
  await start({ ...vault, "Lessons/a/lesson.md": lesson("a", ids.map((id) => block(id)).join("\n")) });
  await done("a");
  await answered(...ids.map((id) => `${id} N 9`), ...ids.slice(0, 9).map((id) => `${id} N`));
  expect((await show()).text).toContain("“Lesson a” is worth another look.");
  await answered("a10 N");
  const { text, html } = await show();
  expect(text).toContain("That is enough review for today. What is left can wait.");
  expect(addresses(html)[0]).toBe("/");
});

test("one question that is due is one, and more are some", async () => {
  await start(two);
  await done("a", "b");
  await answered("a1 G 9");
  expect((await show()).text).toContain("One question is ready to be answered again.");
  await answered("a2 G 9");
  expect((await show()).text).toContain("Some questions are ready to be answered again.");
});

test("an exercise and a parked question that wait on Review are said, each in its own words", async () => {
  const exercise = "```los:exercise\nid: e1\ntitle: T\nprompt: P\nstarter: a = 1\ntests:\n  - name: t\n    code: assert a\nsolution: a = 2\n```\n";
  await start({ ...vault, "Lessons/a/lesson.md": lesson("a", exercise) });
  await done("a");
  await answered("a1 G 9", "a2 G 9", "a3 G 9", "a1 G 1");
  expect((await show()).text).toContain("No topic is weak now.");
  const { getDb, parkedQuestion, skippedExercise } = await import("@/db");
  const db = await getDb();
  await db.insert(parkedQuestion).values({ id: crypto.randomUUID(), learnerId: "me", lessonId: "a", ref: "abc", stepTitle: "One", quote: "", before: "", after: "", question: "Q" });
  let shown = await show();
  expect(shown.text).toContain("A parked question is on Review.");
  expect(addresses(shown.html)[0]).toBe("/review");
  await db.insert(skippedExercise).values({ learnerId: "me", lessonId: "a", exerciseId: "e1" });
  shown = await show();
  expect(shown.text).toContain("An exercise is waiting on Review.");
  expect(addresses(shown.html)[0]).toBe("/review");
});

test("answers to questions of a quiz count like any others, for their topic and for what still holds", async () => {
  await start();
  await answered("a1 G 3", "a-2027-01-05-1 G 3", "a-2027-01-05-1 G 1", "a-2027-01-05-1 N 1", "a-2027-01-05-2 N 1", "a-2027-01-05-3 G 1");
  const { text } = await show();
  expect(text).toMatch(/Strong Lesson a 4 Got it and 1 Not yet in the last 5 answers/);
  expect(text).toContain("1 of 1 answer was Got it");
});

test("right answers that never came back say what is missing", async () => {
  await start();
  await done("a");
  await answered("a1 G", "a2 G", "a3 G");
  const { text } = await show();
  expect(text).toMatch(/Getting there Lesson a 3 Got it in the last 3 answers\. Strong also needs a Got it on a later day\./);
  expect(text).toMatch(/No question has come back yet\. The first comes back on /);
});

test("with too few answers it says how many it takes", async () => {
  await start();
  await done("a");
  await answered("a1 G");
  expect((await show()).text).toMatch(/1 topic is too early to say.*Lesson a 1 answer so far/);
});

test("each layer has the lessons done, as on the roadmap", async () => {
  await start();
  await done("a");
  const { text } = await show();
  expect(text).toMatch(/Sample path 1 of 3 lessons done.*First layer 1 of 2.*Second layer 0 of 1/);
});

test("the minutes say their week, their kinds and since when they count", async () => {
  await start();
  const { getDb, studyTime } = await import("@/db");
  await (await getDb()).insert(studyTime).values([
    { learnerId: "me", day: today, kind: "lesson", minutes: 61 },
    { learnerId: "me", day: today, kind: "review", minutes: 1 },
    { learnerId: "me", day: addDays(today, -14), kind: "quiz", minutes: 7 },
  ]);
  const { text } = await show();
  expect(text).toContain("This week: 62 minutes, 61 in lessons and 1 in Review.");
  expect(text).toMatch(/Counted since \d+ \w+ \d{4}\./);
  expect(text).toMatch(/7 minutes.*0 minutes.*62 minutes/);
});

test("a lesson that left the vault leaves its topic, its layer and the rest standing", async () => {
  await start({ "Roadmaps/r.yaml": roadmap, "Lessons/b/lesson.md": lesson("b") });
  await done("a");
  await answered("a1 N 9", "a2 N 9", "a3 N 9", "b1 G 9", "b2 G 9", "b3 G 9", "b1 G 1");
  const { text, html } = await show();
  expect(text).toContain("“Topic a” is worth another look, but its lesson can’t be opened now.");
  expect(addresses(html)).toEqual(["/roadmap#vault"]);
  expect(text).toMatch(/Weak Topic a 3 Not yet in the last 3 answers\. Its lesson can’t be opened now\./);
  expect(text).toContain("Strong Lesson b");
  expect(text).toContain("First layer 1 of 2");
});

test("a topic that left the roadmap is not shown, but its answers still count for what holds", async () => {
  await start();
  await answered("z1 N 9", "z2 N 9", "z3 N 9", "z1 G 1");
  const { text } = await show();
  expect(text).not.toContain("Weak");
  expect(text).toContain("1 of 1 answer was Got it");
});

test("with a broken roadmap the answers and minutes are still there, and it says where to look", async () => {
  await start({ "Roadmaps/r.yaml": "id: r\nlayers: 3" });
  await answered("a1 G 9", "a1 N 1");
  const { text, html } = await show();
  expect(text).toContain("The roadmap needs a fix");
  expect(text).toContain("0 of 1 answer was Got it");
  expect(addresses(html)).toEqual(["/roadmap#vault"]);
});

test("no streaks, targets, comparison, praise or blame", async () => {
  await start();
  await done("a", "b");
  await answered("a1 N 9", "a2 N 9", "a3 N 9", "a1 N 1", "b1 G 9", "b2 G 9", "b3 G 9", "b1 G 1");
  expect((await show()).text).not.toMatch(/streak|goal|target|average|better|worse|great|well done|only|missed|should|fail|wrong|behind|late\b|%/i);
});

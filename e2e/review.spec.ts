import type { Page } from "@playwright/test";
import { answerFixtureQuestions, databaseQuery, expect, goToStep, learnerTest as test, withVaultFiles } from "./support/test";

const lesson = "/lessons/how-queues-work";
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const panel = (page: Page) => page.getByRole("region", { name: "Exercise: Take the next item" });
const question = (page: Page, name: string) => page.getByRole("region", { name });
const rightCode = "def take_next(items):\n    return items[0] if items else None\n";

async function pick(page: Page, prompt: string, options: string[]) {
  for (const option of options) await question(page, prompt).getByLabel(option).check();
  await question(page, prompt).getByRole("button", { name: "Check" }).click();
}

async function answerShort(page: Page, text: string, rating: string) {
  const short = question(page, "Why does a queue feel fair?");
  await short.getByRole("textbox").fill(text);
  await short.getByRole("button", { name: "Compare" }).click();
  await short.getByRole("button", { name: rating }).click();
  await expect(short.getByText("You said:")).toBeVisible();
}

test("fail, skip, answer wrong, done with a summary, review, answer right, nothing left to review", async ({ page }) => {
  test.slow();
  await page.goto(lesson);
  await goToStep(page, 4);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("Fix this one first", { timeout: 30_000 });
  await page.getByRole("tab", { name: "Solution" }).click();
  await goToStep(page, 5);
  await pick(page, "Three people join a queue.", ["The one who came last"]);
  await pick(page, "Which of these", ["wait", "go"]);
  await answerShort(page, "My first words", "Not yet");

  // Every question is answered, and the solution was opened: the exercise is still left.
  await expect(page.getByRole("heading", { name: "1 exercise left" })).toBeVisible();
  await page.getByRole("button", { name: "Take the next item Exercise, step 4" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Next step", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.locator("dl dd")).toHaveText(["1 skipped", "1 Got it, 2 Not yet", "1 exercise and 2 questions"]);

  await page.getByRole("link", { name: "Go to Today" }).click();
  // With every lesson done, the questions are the main thing, and the exercise waits below.
  await expect(heading(page)).toHaveText("Time to review");
  await expect(page.getByText("2 questions, about 3 minutes")).toBeVisible();
  await expect(page.getByText("1 exercise", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Go to Review" }).click();
  await expect(heading(page)).toHaveText("Review");

  // From memory: nothing on the page, or in what the server sent, tells how it went before.
  const html = await (await page.reload())?.text();
  for (const earlier of ["My first words", "first in, first out", "Nobody can be overtaken"]) expect(html).not.toContain(earlier);
  await expect(page.getByRole("status").filter({ hasText: "to review" })).toHaveText("1 exercise and 2 questions to review.");
  await expect(question(page, "Which of these")).toHaveCount(0);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(1); // The theme.
  await expect(page.getByRole("textbox")).toHaveValue("");

  await pick(page, "Three people join a queue.", ["The one who came first"]);
  await expect(page.getByText("This one is off your list.")).toBeVisible();
  await answerShort(page, "Better words", "Partly");
  await expect(page.getByText("This one stays on your list for another time.")).toBeVisible();
  await expect(page.getByText("1 exercise and 1 question to review.")).toBeVisible();
  // At once: Today waits for no reload to count again.
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("1 question, about 2 minutes")).toBeVisible();
  await page.goBack();
  await expect(question(page, "Three people join a queue.")).toHaveCount(0);
  await answerShort(page, "The best words", "Got it");
  await expect(page.getByText("1 exercise to review.")).toBeVisible();

  await page.getByRole("link", { name: "Open step 4: Take the next item" }).click();
  await expect(page.getByText("Step 4 of 5")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Step 4 of 5")).toBeVisible();
  await page.getByRole("textbox", { name: "Your code" }).fill(rightCode);
  await page.getByRole("button", { name: "Run tests" }).click();
  await expect(panel(page)).toContainText("All 2 tests pass", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Skipped for now" })).toHaveCount(0);
  await page.getByRole("button", { name: "Next step", exact: true }).click();
  await expect(page.locator("dl dd")).toHaveText(["1 passed", "3 Got it", "Nothing"]);
  await expect(page).toHaveURL(lesson);

  await page.goto("/review");
  await expect(heading(page)).toHaveText("Nothing to review");
  await expect(page.getByText("Answers that were “Partly” or “Not yet” come here")).toBeVisible();
  await page.getByRole("link", { name: "Go to Today" }).click();
  await expect(page.getByRole("link", { name: "Go to Review" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Review lesson How does a queue work?" })).toBeVisible();
});

test("a lesson that was done before this rule stays done, and says truly what was not done in it", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() - interval '1 day' from learner",
  );
  await databaseQuery(
    "insert into opened_solution (learner_id, lesson_id, exercise_id, before_passing) select id, 'how-queues-work', 'take-next', true from learner",
  );
  await page.goto(lesson);
  await expect(page.getByText("Step 1 of 5")).toBeVisible();
  await goToStep(page, 5);
  await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
  await expect(page.locator("dl dd")).toHaveText(["1 not passed yet", "3 not answered", "1 exercise"]);
});

test("a question that changed while Review was open says so", async ({ page, context }) => {
  const other = await context.newPage();
  const file = (option: string) => ({
    "Lessons/sample-review/lesson.md": `---\nid: sample-review\ntitle: A sample\nsummary: S\ntimeBox: 5\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\n\`\`\`los:question\nid: sample-pick\nkind: single\nprompt: Pick one.\noptions: [${option}, other]\nanswer: other\nexplanation: Because.\nnodes: []\n\`\`\`\n`,
  });
  await withVaultFiles(page, file("old"), async () => {
    await page.goto("/lessons/sample-review");
    await pick(page, "Pick one.", ["old"]);
    await expect(page.getByRole("heading", { name: "Lesson done" })).toBeVisible();
    await page.goto("/review");
    await withVaultFiles(other, file("new"), async () => {
      await pick(page, "Pick one.", ["old"]);
      await expect(page.getByText("This question has changed.")).toBeVisible();
      await page.getByRole("button", { name: "Open Review again" }).click();
      // The old answer no longer fits, but it was not right, so the question stays, as it is now.
      await expect(question(page, "Pick one.").getByLabel("new")).toBeVisible();
      await pick(page, "Pick one.", ["other"]);
      await expect(page.getByText("Nothing left to review.")).toBeVisible();
    });
  });
});

test("a visit from Review leaves the place and the lesson to resume as they were", async ({ page }) => {
  test.slow();
  const steps = Array.from({ length: 9 }, (_, index) => `Part ${index + 1}`);
  const exercise = "```los:exercise\nid: sample-visit\ntitle: A small task\nprompt: Do it.\nstarter: x = 0\ntests: [{ name: works, code: assert x }]\nsolution: x = 1\n```\n";
  const quiz = "```los:question\nid: sample-visit-question\nkind: single\nprompt: Pick one.\noptions: [this, that]\nanswer: this\nexplanation: E\nnodes: []\n```\n";
  const parts: Record<number, string> = { 1: exercise, 2: quiz };
  const files = {
    "Lessons/sample-visit/lesson.md": `---\nid: sample-visit\ntitle: A visited sample\nsummary: S\ntimeBox: 9\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n${steps.map((title, index) => `## ${title}\n\n${parts[index] ?? "Text.\n"}`).join("\n")}`,
    "Roadmaps/sample-visit-path.yaml": JSON.stringify({
      id: "sample-visit-path",
      title: "Sample visit path",
      layers: [{ id: "one", title: "One", nodes: [{ id: "visited", title: "Visited", lesson: "sample-visit", depth: "job-ready", minutes: 9, difficulty: 1 }] }],
    }),
  };
  await databaseQuery(
    `insert into lesson_progress (learner_id, lesson_id, trail, touched_at) select id, 'sample-visit', '{${steps.slice(0, 8).join(",")}}', now() - interval '1 day' from learner`,
  );
  await databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail, touched_at) select id, 'how-queues-work', '{a}', now() - interval '1 hour' from learner");
  await databaseQuery("insert into opened_solution (learner_id, lesson_id, exercise_id, before_passing) select id, 'sample-visit', 'sample-visit', true from learner");
  await databaseQuery(
    `insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result) select id, 'sample-visit', 'sample-visit-question', '{}', '["that"]', 'not-yet' from learner`,
  );
  const next = page.getByRole("button", { name: "Next step", exact: true });
  const visit = async () => {
    await page.goto("/review");
    await page.getByRole("link", { name: "Open step 2: A small task" }).click();
    await expect(page.getByText("Step 2 of 9")).toBeVisible();
    await page.waitForLoadState("networkidle");
  };
  const today = async () => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await expect(heading(page)).toBeVisible();
  };
  await withVaultFiles(page, files, async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "25 minutes" }).click();
    await expect(heading(page)).toHaveText("How does a queue work?");

    await visit();
    await today();
    await expect(heading(page)).toHaveText("How does a queue work?");
    await page.goto("/review");
    await pick(page, "Pick one.", ["this"]);
    await expect(page.getByText("1 exercise to review.")).toBeVisible();
    await today();
    await expect(heading(page)).toHaveText("How does a queue work?");
    await databaseQuery("delete from lesson_progress where lesson_id = 'how-queues-work'");
    await page.reload();
    await expect(heading(page)).toHaveText("A visited sample");
    await expect(page.getByText("steps 8 to 9 of 9")).toBeVisible();

    // Skipping there and going through steps that were seen before changes nothing either.
    await visit();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await next.click();
    await next.click();
    await expect(page.getByText("Step 4 of 9")).toBeVisible();
    await today();
    await expect(page.getByText("steps 8 to 9 of 9")).toBeVisible();

    // Once back at the saved place, the place follows the learner again.
    await visit();
    for (let step = 3; step <= 8; step++) await next.click();
    await expect(page.getByText("Step 8 of 9")).toBeVisible();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await today();
    await expect(page.getByText("steps 7 to 9 of 9")).toBeVisible();

    // Done lessons are in the order they were done, also when one was opened again later.
    await databaseQuery("update lesson_progress set done_at = now() - interval '2 days', touched_at = now()");
    await databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail, touched_at, done_at) select id, 'how-queues-work', '{a}', now() - interval '1 day', now() - interval '1 day' from learner");
    await page.reload();
    await expect(page.getByRole("region", { name: "Done lessons" }).getByRole("listitem")).toHaveText([/How does a queue work/, /A visited sample/]);
  });
});

test("Review takes in what was still being saved, and leaves the question being answered alone", async ({ page }) => {
  await databaseQuery(
    "insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'how-queues-work', '{a}', '{a}', now() from learner",
  );
  await answerFixtureQuestions();
  await page.goto(lesson);
  await goToStep(page, 5);
  await page.waitForLoadState("networkidle");
  const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
  let held = 0;
  await page.route("**/lessons/**", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    held++;
    await released;
    return route.continue();
  });
  // Right before, wrong now, and at once to Review.
  await question(page, "Three people join a queue.").getByRole("button", { name: "Answer again" }).click();
  await pick(page, "Three people join a queue.", ["The one who came last"]);
  await expect.poll(() => held).toBe(1);
  await page.getByRole("link", { name: "Go to Review" }).click();
  await expect(page.getByText("2 questions to review.")).toBeVisible();
  const text = question(page, "Why does a queue feel fair?").getByRole("textbox");
  await text.fill("Being written");
  // Solved elsewhere meanwhile.
  await databaseQuery(
    `insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result) select id, 'how-queues-work', 'queue-examples', '{}', '["wait", "  go"]', 'got-it' from learner`,
  );
  release(undefined);
  await expect(question(page, "Three people join a queue.")).toBeVisible();
  await expect(question(page, "Which of these")).toHaveCount(0);
  await expect(page.getByText("2 questions to review.")).toBeVisible();
  await expect(text).toHaveValue("Being written");
  await expect(text).toBeFocused();
});

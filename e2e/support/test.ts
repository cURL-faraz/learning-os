import { AxeBuilder } from "@axe-core/playwright";
import { createHmac, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { test as base, type BrowserContext, type Page, type Request } from "@playwright/test";
import { Client } from "pg";

export { expect } from "@playwright/test";

/** Runs one statement in the app's own database, and gives its rows. */
export async function databaseQuery(statement: string): Promise<unknown[]> {
  const client = new Client({ connectionString: process.env["E2E_DATABASE_URL"] });
  await client.connect();
  const { rows } = await client.query<Record<string, unknown>>(statement);
  await client.end();
  return rows;
}

/** Presses "Refresh vault" on the roadmap, and waits until the app has read the vault again. */
async function refreshVault(page: Page) {
  const refresh = page.getByRole("button", { name: "Refresh vault" });
  if (!(await refresh.isVisible())) await page.locator("#vault summary").click();
  const answered = page.waitForResponse((response) => response.request().method() === "POST");
  await refresh.click();
  await answered;
}

/** Adds files to the vault that all tests share, for as long as `whileThere` takes. */
export async function withVaultFiles(page: Page, files: Record<string, string>, whileThere: () => Promise<void>) {
  const place = (name: string) => path.join(process.env["E2E_VAULT"] ?? "", name);
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(path.dirname(place(name)), { recursive: true });
      await writeFile(place(name), content);
    }
    await page.goto("/roadmap");
    await refreshVault(page);
    await whileThere();
  } finally {
    for (const name of Object.keys(files)) await rm(place(name), { force: true });
    await page.goto("/roadmap");
    await refreshVault(page);
  }
}

/** Opens a step of a lesson, counted from 1, through the list of steps. */
export async function goToStep(page: Page, step: number) {
  const steps = page.getByRole("navigation", { name: "Steps" });
  await steps.getByRole("button", { name: /^Step \d+ of/ }).click();
  await steps.getByRole("listitem").nth(step - 1).getByRole("button").click();
  await base.expect(page.getByText(`Step ${step} of`)).toBeVisible();
}

/** Keeps the first such action from the server until it is let through, or as many of them as `most` says. */
export async function holdAction(page: Page, isIt: (request: Request) => boolean, most = 1) {
  const { promise: isLetThrough, resolve } = Promise.withResolvers<undefined>();
  let held = 0;
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST" || held >= most || !isIt(route.request())) return route.fallback();
    held++;
    await isLetThrough;
    await route.continue();
  });
  return { isHeld: () => base.expect.poll(() => held).toBeGreaterThan(0), letThrough: () => { resolve(undefined); } };
}

/** Answers the questions of the fixture lesson, straight in the database: the first one right, the others not yet. */
export async function answerFixtureQuestions() {
  await databaseQuery(`insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result)
    select learner.id, 'how-queues-work', question, '{queues}', response::jsonb, result from learner, (values
      ('queue-order', '["The one who came first"]', 'got-it'),
      ('queue-examples', '["queue"]', 'not-yet'),
      ('queue-fair', '["An earlier answer"]', 'partly')) as answers (question, response, result)`);
}

/** A lesson was done before that the vault no longer has, so the next one stays the main thing on Today. */
export const doneBefore = () => databaseQuery("insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at) select id, 'an-earlier-lesson', '{a}', '{a}', now() - interval '20 days' from learner");

/** Sets the size, and gives what checks a screen in both themes: it fits, passes axe and has no small target. With SHOTS it takes a picture, too. */
export async function screenChecker(page: Page, name: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  return async (screen: string) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      // The links in the header fade to their new colour.
      await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(resolve); }));
      await base.expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
      base.expect(await page.evaluate(() => document.documentElement.scrollWidth), screen).toBeLessThanOrEqual(width);
      base.expect((await new AxeBuilder({ page }).analyze()).violations, `${screen} in ${colorScheme}`).toEqual([]);
      const small = await page.locator("main").locator("a, button, label:has(input)").evaluateAll((all) =>
        all.filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width < 44 || height < 44).length);
      base.expect(small, `${screen} has small targets`).toBe(0);
      if (process.env["SHOTS"]) await page.screenshot({ path: `${process.env["SHOTS"]}/${name}-${colorScheme}-${screen}.png`, fullPage: true });
    }
  };
}

const MANY = 34;

/** A lesson that is on no roadmap, with many questions, for `withVaultFiles`. */
export const manyQuestions = {
  "Lessons/sample-many/lesson.md": `---\nid: sample-many\ntitle: Many small things\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\n${Array.from(
    { length: MANY },
    (_, index) => `\`\`\`los:question\nid: sample-many-${index + 1}\nkind: single\nprompt: Which one is right in sample ${index + 1}?\noptions: [this one, that one]\nanswer: this one\nexplanation: It is the first of the two.\nnodes: []\n\`\`\`\n`,
  ).join("\n")}`,
};

/** Every lesson is done, and each of the many questions was right once, three weeks ago: the higher its number, the longer ago. */
export async function answeredWeeksAgo() {
  await databaseQuery(`insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at)
    select learner.id, lesson, '{a}', '{a}', now() - interval '21 days' from learner, (values ('how-queues-work'), ('sample-many')) as done (lesson)`);
  await databaseQuery(`insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result, answered_at)
    select learner.id, 'sample-many', 'sample-many-' || number, '{}', '["this one"]', 'got-it', now() - interval '21 days' - number * interval '1 day'
    from learner, generate_series(1, ${MANY}) as number`);
}

const YEAR = { layers: 6, nodes: 48 };

/** A roadmap whose every node has a lesson with three questions, for `withVaultFiles`. */
export const yearOfLessons: Record<string, string> = {
  "Roadmaps/year-path.yaml": JSON.stringify({
    id: "year-path",
    title: "A year of topics",
    layers: Array.from({ length: YEAR.layers }, (_, layer) => ({
      id: `year-${layer + 1}`,
      title: `Sample part ${layer + 1}`,
      nodes: Array.from({ length: YEAR.nodes }, (_, n) => n + 1)
        .filter((n) => n % YEAR.layers === layer)
        .map((n) => ({ id: `year-topic-${n}`, title: `Sample topic ${n}${n % 5 ? "" : " with a title long enough to wrap"}`, lesson: `year-lesson-${n}`, depth: "job-ready", minutes: 10, difficulty: 1, requires: [] })),
    })),
  }),
  ...Object.fromEntries(Array.from({ length: YEAR.nodes }, (_, index) => index + 1).map((n) => [
    `Lessons/year-lesson-${n}/lesson.md`,
    `---\nid: year-lesson-${n}\ntitle: Sample lesson ${n}\nsummary: S\ntimeBox: 10\ndifficulty: 1\noutcome: O\nsources: []\n---\n\n## One\n\n${[1, 2, 3].map((q) => `\`\`\`los:question\nid: year-${n}-${q}\nkind: single\nprompt: Which one is right in sample ${n}, question ${q}?\noptions: [this one, that one]\nanswer: this one\nexplanation: It is the first of the two.\nnodes: [year-topic-${n}]\n\`\`\`\n`).join("\n")}`,
  ])),
};

/** 40 of those lessons are done. Each question was answered about once a month, some topics worse than others, with study on most days. */
export async function studiedForAYear() {
  await databaseQuery(`insert into lesson_progress (learner_id, lesson_id, trail, end_trail, done_at)
    select learner.id, 'year-lesson-' || n, '{One}', '{One}', now() - n * interval '8 days' from learner, generate_series(1, 40) as n`);
  await databaseQuery(`insert into question_answer (learner_id, lesson_id, question_id, node_ids, response, result, answered_at)
    select learner.id, 'year-lesson-' || n, 'year-' || n || '-' || q, array['year-topic-' || n], '["this one"]',
      case when n % 7 = 0 and (month + q) % 3 > 0 then 'not-yet' when n % 4 = 0 and month % 2 = 0 then 'partly' else 'got-it' end,
      now() - month * interval '30 days' - n * interval '1 hour' - q * interval '1 minute'
    from learner, generate_series(1, 40) as n, generate_series(1, 3) as q, generate_series(0, 11) as month`);
  await databaseQuery(`insert into study_time (learner_id, day, kind, minutes)
    select learner.id, current_date - ago, kind, 5 + (ago * 7) % 40 from learner, generate_series(0, 364) as ago, (values ('lesson'), ('review')) as kinds (kind) where ago % 5 > 0`);
}

/** Gives the learner a sample quiz for the day this many days ago, straight in the database. Its first question has the answer "In a line", its second "In a line" and "In a ring". */
export async function addQuiz({ daysAgo = 0, title = "Standing in line", lessonId = "how-queues-work" } = {}): Promise<{ id: string; day: string }> {
  const day = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
  const shared = { nodes: ["queues"], explanation: "Hidden words: they stand one behind the other." };
  const options = ["In a line", "In a heap", "In a ring"];
  const questions = [
    { ...shared, id: `${day}-1`, kind: "single", prompt: "How do people wait at a till?", options, answer: "In a line" },
    { ...shared, id: `${day}-2`, kind: "multiple", prompt: "Which ways keep the order?", options, answer: ["In a line", "In a ring"] },
    { ...shared, id: `${day}-3`, kind: "short", prompt: "Why does nobody push in?", answer: "Secret model: the order is agreed." },
  ].map((question) => ({ lessonId, question }));
  const [row] = await databaseQuery(
    `insert into quiz (learner_id, origin, day, title, questions) select id, 'exchange', '${day}', '${title}', '${JSON.stringify(questions)}'::jsonb from learner returning id`,
  );
  return { id: (row as { id: string }).id, day };
}

/** Replaces the learner with a fresh one and creates their login session, straight in the database. */
async function logIn(context: BrowserContext, baseURL: string) {
  const client = new Client({ connectionString: process.env["E2E_DATABASE_URL"] });
  await client.connect();
  const [id, token] = [randomUUID(), randomUUID()];
  await client.query("delete from learner");
  await client.query("insert into learner (id, name, email) values ($1, 'Test Learner', 'learner@example.test')", [id]);
  await client.query(
    "insert into login_account (id, provider_id, account_id, learner_id) values ($1, 'github', '1001', $2)",
    [randomUUID(), id],
  );
  await client.query(
    "insert into login_session (id, token, learner_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')",
    [randomUUID(), token, id],
  );
  await client.end();

  const signature = createHmac("sha256", process.env["E2E_AUTH_SECRET"] ?? "").update(token).digest("base64");
  await context.addCookies([
    {
      name: "learning-os.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      url: baseURL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/** `test` starts anonymous. `learnerTest` starts logged in as a new learner with no progress. */
export const test = base;
export const learnerTest = base.extend<{ loggedIn: undefined }>({
  loggedIn: [
    async ({ context, baseURL }, use) => {
      await logIn(context, baseURL ?? "");
      await use(undefined);
    },
    { auto: true },
  ],
});

import { randomUUID } from "node:crypto";
import MarkdownIt from "markdown-it";
import { beforeAll, beforeEach, expect, test } from "vitest";
import type { Lesson, Part } from "@/content";
import { getDb, learner, mark } from "@/db";
import { saveMarks } from "@/marks";
import { recordAnswer, recordAttempt, recordSolutionOpened, recordStep } from "@/progress";
import { answerInOwnWords, parkQuestion, takeAnswer } from "@/questions";
import { quoteAt } from "@/text";
import { stubEnv } from "../../tests/support/env";
import { cheatSheetMarkdown, getCheatSheet, getCheatSheets, getNoteFiles, getOwnNotes, makeCheatSheet, saveOwnNotes, textsOf, type SheetInput } from "./index";

const text = "A queue serves whoever came first.";
const single = (id: string, right: string): Part => ({
  kind: "question",
  question: { id, kind: "single", prompt: `Which one, ${id}?`, options: ["left", "right"], answer: right, explanation: `Because of ${id}.`, nodes: [] },
});
const lesson: Lesson = {
  id: "queues", title: "How does a queue work?", summary: "s", timeBox: 10, difficulty: 1, outcome: "You can say why a queue is fair.", sources: [],
  keyPoints: ["First in, first out.", "Join at the back.", "Leave from the front."],
  steps: [
    { title: "One", core: [{ kind: "text", html: `<p>${text}</p>\n` }, single("known", "left"), single("missed", "right"), single("secret", "right")], underTheHood: null, sources: [] },
    {
      title: "Two",
      core: [
        { kind: "exercise", exercise: { id: "take", title: "Take the next one", prompt: "p", starter: "", tests: [{ name: "t", code: "t" }], hints: [], solution: "the_solution()" } },
        { kind: "exercise", exercise: { id: "opened", title: "Another", prompt: "p", starter: "", tests: [{ name: "t", code: "t" }], hints: [], solution: "opened_solution()" } },
      ],
      underTheHood: null,
      sources: [],
    },
  ],
};
const quote = (words: string) => quoteAt("One", text, text.indexOf(words), text.indexOf(words) + words.length);
const reading = (...lessons: Lesson[]) => (ids: string[]) => Promise.resolve(new Map(lessons.filter(({ id }) => ids.includes(id)).map((lesson) => [lesson.id, lesson])));
const appUrl = "https://notes.example.test";

/** The latest one counts, and the clock counts in milliseconds. */
const nextMoment = () => new Promise((resolve) => setTimeout(resolve, 3));

let me = "";
let count = 0;
beforeAll(async () => {
  stubEnv();
  await getDb();
});
beforeEach(async () => {
  stubEnv();
  me = `writer-${++count}`;
  await (await getDb()).insert(learner).values({ id: me, name: "Learner", email: `${me}@example.test` });
});

/** A learner who did something of everything. */
async function learn() {
  await recordStep(me, lesson, { index: 0, title: "One", isSeen: true });
  await saveMarks(me, "queues", {
    save: [
      { id: randomUUID(), kind: "highlight", meaning: "example", ...quote("whoever came first") },
      { id: randomUUID(), kind: "highlight", meaning: "key-idea", ...quote("A queue") },
      { id: randomUUID(), kind: "stop", ...quote(text) },
    ],
    remove: [],
  });
  await recordAnswer(me, lesson, { questionId: "known", response: ["left"] });
  await recordAnswer(me, lesson, { questionId: "missed", response: ["left"] });
  await recordAttempt(me, lesson, "take", { id: randomUUID(), passed: true, durationMs: 1, code: "first_try()", results: null });
  await nextMoment();
  await recordAttempt(me, lesson, "take", { id: randomUUID(), passed: true, durationMs: 1, code: "my_code()", results: null });
  await recordAttempt(me, lesson, "take", { id: randomUUID(), passed: false, durationMs: 1, code: "broken()", results: null });
  await recordAttempt(me, lesson, "opened", { id: randomUUID(), passed: false, durationMs: 1, code: "not_yet()", results: null });
  await recordSolutionOpened(me, lesson, "opened");
  const id = randomUUID();
  const ref = await parkQuestion(me, "queues", { id, question: "Is it always fair?", ...quote("first") });
  await answerInOwnWords(me, id, "Mostly.", null);
  await takeAnswer(me, { version: 1, ref, lesson: "queues", question: "?", answer: "Yes, by **order**.", sources: ["https://example.com/a", "A book"] });
  await parkQuestion(me, "queues", { id: randomUUID(), question: "Still open?", ...quote("queue") });
  await saveOwnNotes(me, "queues", { text: "Remember the *shop*.", version: 0 });
}

test("a cheat sheet has all that the learner did, and the place of each", async () => {
  await learn();
  const sheet = await getCheatSheet(me, "queues", reading(lesson));
  expect(sheet).toMatchObject({
    title: lesson.title, hasLesson: true, outcome: lesson.outcome, keyPoints: lesson.keyPoints, ownNotes: "Remember the *shop*.", openQuestions: 1,
    highlights: [
      { meaning: "key-idea", entries: [{ quote: "A queue", step: 0 }] },
      { meaning: "example", entries: [{ quote: "whoever came first", step: 0 }] },
    ],
    questions: [{ question: "Is it always fair?", step: 0, ownAnswer: "Mostly.", answer: { markdown: "Yes, by **order**." } }],
    toReview: [{ prompt: "Which one, missed?", result: "not-yet", response: ["left"], answer: ["right"], explanation: "Because of missed.", step: 0 }],
    code: [{ title: "Take the next one", code: "my_code()", step: 1 }],
  });
  expect(await getCheatSheets(me, reading(lesson))).toEqual([sheet]);
  // The search reads what is shown, not its Markdown.
  const texts = sheet ? textsOf(sheet) : [];
  expect(texts.map(({ part }) => part)).toEqual(["Outcome", "Key point", "Key point", "Key point", "Highlight", "Highlight", "Own notes", "Question", "Answer to review", "Code"]);
  expect(texts.find(({ part }) => part === "Own notes")?.text.trim()).toBe("Remember the shop.");
  expect(texts.find(({ part }) => part === "Question")?.text).toContain("Yes, by order.");
});

test("what was not answered, passed or got wrong gives nothing away, in no form", async () => {
  await learn();
  const [sheet] = await getCheatSheets(me, reading(lesson));
  if (!sheet) throw new Error("There is no sheet.");
  for (const form of [JSON.stringify(sheet), JSON.stringify(textsOf(sheet)), cheatSheetMarkdown(sheet, appUrl)]) {
    expect(form).toContain("my_code()");
    expect(form).not.toMatch(/secret|the_solution|opened_solution|not_yet\(|broken|first_try|Because of known/);
  }
});

test("a question that was changed since it was answered gives nothing away", async () => {
  await recordAnswer(me, lesson, { questionId: "missed", response: ["left"] });
  const changed = structuredClone(lesson);
  const part = changed.steps[0]?.core[2];
  if (part?.kind !== "question" || part.question.kind !== "single") throw new Error("no question");
  part.question.options = ["up", "right"];
  expect((await getCheatSheet(me, "queues", reading(changed)))?.toReview).toEqual([]);
});

test("without its lesson, the learner's own part is all there", async () => {
  await learn();
  const sheet = await getCheatSheet(me, "queues", reading());
  expect(sheet).toMatchObject({
    title: "queues", hasLesson: false, outcome: null, keyPoints: [], toReview: [], ownNotes: "Remember the *shop*.",
    highlights: [{ entries: [{ quote: "A queue", step: null }] }, { entries: [{ step: null }] }],
    questions: [{ question: "Is it always fair?", ownAnswer: "Mostly.", step: null }],
    code: [{ title: "take", code: "my_code()", step: null }],
  });
  expect(sheet && cheatSheetMarkdown(sheet, appUrl)).toContain("This lesson can’t be opened now.");
  // An error of the vault is not taken for lessons that are gone.
  await expect(getCheatSheets(me, () => Promise.reject(new Error("no vault")))).rejects.toThrow("no vault");
});

test("only started lessons have a sheet, the last one first, and nobody else's", async () => {
  expect(await getCheatSheets(me, reading(lesson))).toEqual([]);
  expect(await getCheatSheet(me, "queues", reading(lesson))).toBeNull();
  await recordStep(me, lesson, { index: 0, title: "One", isSeen: true });
  await nextMoment();
  await recordStep(me, { ...lesson, id: "stacks" }, { index: 0, title: "One", isSeen: true });
  await saveOwnNotes(me, "emptied", { text: " \n", version: 0 });
  expect((await getCheatSheets(me, reading(lesson))).map(({ lessonId }) => lessonId)).toEqual(["stacks", "queues"]);
  const other = `${me}-other`;
  await (await getDb()).insert(learner).values({ id: other, name: "Other", email: `${other}@example.test` });
  expect(await getCheatSheets(other, reading(lesson))).toEqual([]);
});

test("own notes never overwrite what another tab saved", async () => {
  expect(await getOwnNotes(me, "queues")).toEqual({ text: "", version: 0 });
  expect(await saveOwnNotes(me, "queues", { text: "  one\r\ntwo\u0000", version: 0 })).toEqual({ isSaved: true, latest: { text: "  one\ntwo", version: 1 } });
  // Another tab that also started from nothing.
  expect(await saveOwnNotes(me, "queues", { text: "mine", version: 0 })).toEqual({ isSaved: false, latest: { text: "  one\ntwo", version: 1 } });
  expect(await saveOwnNotes(me, "queues", { text: "both", version: 1 })).toMatchObject({ isSaved: true, latest: { version: 2 } });
  expect(await saveOwnNotes(me, "queues", { text: "late", version: 1 })).toMatchObject({ isSaved: false, latest: { text: "both" } });
  // The first answer did not arrive, so the page sends the same again.
  expect(await saveOwnNotes(me, "queues", { text: "both", version: 1 })).toEqual({ isSaved: true, latest: { text: "both", version: 2 } });
  const raced = await Promise.all(["a", "b", "c"].map((text) => saveOwnNotes(me, "queues", { text, version: 2 })));
  expect(raced.filter(({ isSaved }) => isSaved)).toHaveLength(1);
});

const nasty = [
  "# Heading\n---\ntitle: x\n---",
  "```\nopen fence",
  "<script>alert(1)</script> <!-- open",
  "[[Other note]] ![[embed]] [a](https://example.com) %% open $$ open #tag",
  "| a | b |\n|---|---|",
  "> [!warning] x\n- [ ] y",
  "<%* tp.file.delete() %> `<% x %>`",
  "صف یعنی [[نوبت]]\n\n۱. یک",
];

test.each(nasty)("%j anywhere in a sheet leaves the file whole", (words) => {
  const input: SheetInput = {
    lessonId: "queues",
    lesson: { ...lesson, title: words, outcome: words, keyPoints: [words, words, words] },
    marks: [{ id: "m", kind: "highlight", meaning: "confusing", stepTitle: "One", quote: words, before: "", after: "", place: null }],
    questions: [{ id: "q", ref: "qaaaa", lessonId: "queues", stepTitle: "One", quote: words, before: "", after: "", question: words, step: 0, range: null, ownAnswer: words, answer: { html: "", markdown: words, sources: [{ title: words, url: null }] } }],
    answers: new Map([["missed", { state: "answered", isToReview: true, answer: { result: "partly", response: [words] } }]]),
    quizQuestions: [{ question: { id: "2027-01-05-1", kind: "single", prompt: words, options: [words, "b"], answer: words, explanation: words, nodes: [] }, progress: { state: "answered", isToReview: true, answer: { result: "not-yet", response: ["b"] } } }],
    code: [{ exerciseId: "take", code: words }],
    ownNotes: words,
  };
  const file = cheatSheetMarkdown(makeCheatSheet(input), appUrl);
  expect(file).toMatch(/^# /);
  const html = new MarkdownIt({ html: true }).render(file);
  expect([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map(([, name]) => name)).toEqual(["Key points", "Highlights", "Own notes", "Questions", "Answers to review", "Your code"]);
  expect(html.match(/<h1>/g)).toHaveLength(1);
  expect(html).not.toMatch(/<(script|img|div)|<!--/);
  expect(file).not.toContain("<%");
  // Only the app's own links.
  for (const [, href] of html.matchAll(/href="([^"]*)"/g)) expect(href).toMatch(/^https:\/\/notes\.example\.test\/(lessons|notes)\/queues(\?step=\d)?$/);
  const outsideCode = file.replace(/^(`{3,}).*\n[^]*?\n\1$/gm, "").replace(/\\[^\w\s]/g, "");
  expect(outsideCode).not.toMatch(/\[\[|%%|\$\$|(^|\s)#\w/);
});

test("the file for Obsidian is plain, and the same each time", async () => {
  await learn();
  const [file, ...others] = await getNoteFiles(me, reading(lesson), appUrl);
  expect(others).toEqual([]);
  expect(file?.name).toBe("queues.md");
  expect(file?.text).toMatchInlineSnapshot(`
    "# How does a queue work?

    *Learning OS writes this file. What you change here is overwritten: write in \`Notes/Mine/\`, or in the app.*

    [Open the lesson](https://notes.example.test/lessons/queues) · [Open in Learning OS](https://notes.example.test/notes/queues)

    You can say why a queue is fair.

    ## Key points

    - First in, first out.
    - Join at the back.
    - Leave from the front.

    ## Highlights

    ### Key idea

    > A queue

    [Step 1](https://notes.example.test/lessons/queues?step=1)

    ### Example

    > whoever came first

    [Step 1](https://notes.example.test/lessons/queues?step=1)

    ## Own notes

    Remember the *shop*.

    ## Questions

    ### Is it always fair?

    > first

    **Your answer**

    Mostly.

    **Answer**

    Yes, by **order**.

    **Sources**

    - <https://example.com/a>
    - A book

    [Step 1](https://notes.example.test/lessons/queues?step=1)

    1 question still open.

    ## Answers to review

    ### Which one, missed?

    **Your answer: Not yet**

    - left

    **The answer**

    - right

    Because of missed.

    [Step 1](https://notes.example.test/lessons/queues?step=1)

    ## Your code

    ### Take the next one

    \`\`\`python
    my_code()
    \`\`\`

    [Step 2](https://notes.example.test/lessons/queues?step=2)
    "
  `);
  expect(await getNoteFiles(me, reading(lesson), appUrl)).toEqual([file]);
});

test("a name that is no id never becomes a file", async () => {
  await saveOwnNotes(me, "../Mine/x", { text: "x", version: 0 });
  expect(await getNoteFiles(me, reading(), appUrl)).toEqual([]);
});

test("entries stand in the order of the lesson, however they were made, and always the same", () => {
  const at = (id: string, step: number, from: number) => ({ id, stepTitle: "One", quote: id, before: "", after: "", place: { step, from, to: from + 1 } });
  const marks = [at("late", 1, 5), at("second", 0, 20), at("first", 0, 3)].map((mark) => ({ ...mark, kind: "highlight" as const, meaning: "example" as const }));
  const asked = (id: string, from: number) => ({ id, ref: id, lessonId: "queues", stepTitle: "One", quote: "x", before: "", after: "", question: id, step: 0, range: { from, to: from + 1 }, ownAnswer: "a", answer: null });
  const twoCodes = structuredClone(lesson);
  const sheet = makeCheatSheet({ lessonId: "queues", lesson: twoCodes, marks, questions: [asked("b", 9), asked("a", 2)], answers: new Map(), quizQuestions: [], code: [{ exerciseId: "opened", code: "2" }, { exerciseId: "take", code: "1" }], ownNotes: "" });
  expect(sheet.highlights[0]?.entries.map(({ quote }) => quote)).toEqual(["first", "second", "late"]);
  expect(sheet.questions.map(({ question }) => question)).toEqual(["a", "b"]);
  expect(sheet.code.map(({ code }) => code)).toEqual(["1", "2"]);
});

test("marks made at the same moment always come in the same order", async () => {
  const ids = Array.from({ length: 6 }, () => randomUUID());
  const gone = { stepTitle: "Gone", before: "", after: "" };
  for (const id of ids) await saveMarks(me, "queues", { save: [{ id, kind: "highlight", meaning: "example", quote: id, ...gone }], remove: [] });
  await (await getDb()).update(mark).set({ createdAt: new Date(0) });
  const sheet = await getCheatSheet(me, "queues", reading(lesson));
  expect(sheet?.highlights[0]?.entries.map(({ quote }) => quote)).toEqual(ids.sort());
});

test("key points may hold code, open questions are named, and own headings fit under the part", async () => {
  await parkQuestion(me, "queues", { id: randomUUID(), question: "Still open?", ...quote("queue") });
  await saveOwnNotes(me, "queues", { text: "## Mine", version: 0 });
  const [file] = await getNoteFiles(me, reading({ ...lesson, keyPoints: ["Use `pop(0)`.", "Two.", "Three."] }), appUrl);
  expect(file?.text).toContain("- Use `pop(0)`.");
  expect(file?.text).toContain("\n1 question still open.\n");
  expect(file?.text).toContain("## Own notes\n\n### Mine\n");
});

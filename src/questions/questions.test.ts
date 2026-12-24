import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, expect, test } from "vitest";
import type { Lesson } from "@/content";
import { getDb, learner } from "@/db";
import { quoteAt } from "@/text";
import { stubEnv } from "../../tests/support/env";
import {
  answerInOwnWords, countQuestions, getAllQuestions, getQuestions, parkQuestion, removeQuestion, rewordQuestion, takeAnswer, type QuestionInput,
} from "./index";

let me = "";
let count = 0;

beforeAll(async () => {
  stubEnv();
  await getDb();
});
beforeEach(async () => {
  stubEnv();
  me = await newLearner();
});

async function newLearner(): Promise<string> {
  const id = `asker-${++count}`;
  await (await getDb()).insert(learner).values({ id, name: "Learner", email: `${id}@example.test` });
  return id;
}

const text = "A queue serves whoever came first.";
const lesson = (...steps: [title: string, text: string][]): Lesson => ({
  id: "l", title: "l", summary: "s", timeBox: 10, difficulty: 1, outcome: "o", sources: [],
  steps: steps.map(([title, text]) => ({ title, core: [{ kind: "text", html: `<p>${text}</p>\n` }], underTheHood: null, sources: [] })),
});
const now = lesson(["One", text], ["Two", "A stack turns that order round."]);

const about = (words: string, question = "Why?"): QuestionInput => {
  const from = text.indexOf(words);
  return { id: randomUUID(), question, ...quoteAt("One", text, from, from + words.length) };
};
const aboutStep = (stepTitle: string, question = "Why?"): QuestionInput => ({ id: randomUUID(), question, stepTitle, quote: "", before: "", after: "" });
/** The oldest comes first, and the clock counts in milliseconds. */
const nextMoment = () => new Promise((resolve) => setTimeout(resolve, 3));
const only = async (lesson = now) => {
  const [question, ...others] = await getQuestions(me, lesson);
  if (!question || others.length) throw new Error("There is not exactly one question.");
  return question;
};
const file = (ref: string, change: object = {}) => ({ version: 1, ref, lesson: "l", question: "Why?", answer: "Because of **order**.", ...change });

/** One that is not there yet always gets a ref. */
const parkNew = async (...parked: Parameters<typeof parkQuestion>) => (await parkQuestion(...parked)) ?? "none";

test("a question comes back at its words or at its step, and is not lost when they change", async () => {
  await parkQuestion(me, "l", about("whoever came first"));
  await nextMoment();
  await parkQuestion(me, "l", aboutStep("Two"));
  expect(await getQuestions(me, now)).toMatchObject([
    { question: "Why?", quote: "whoever came first", step: 0, range: { from: 15, to: 33 }, ownAnswer: null, answer: null },
    { quote: "", stepTitle: "Two", step: 1, range: null },
  ]);
  expect(await getQuestions(me, lesson(["New", "Other words."]))).toMatchObject([{ step: null, range: null }, { step: null, range: null }]);
  expect(await getQuestions(await newLearner(), now)).toEqual([]);
});

test("every question gets its own ref, as the exchange asks", async () => {
  const refs = await Promise.all(Array.from({ length: 40 }, () => parkQuestion(me, "l", aboutStep("One"))));
  expect(new Set(refs).size).toBe(40);
  for (const ref of refs) expect(ref).toMatch(/^[a-z][a-z\d]{1,15}$/);
});

test("parking the same question again keeps one, with its ref", async () => {
  const question = about("queue", "Why\r\nthis?\u0000 ");
  const ref = await parkNew(me, "l", question);
  expect((await only()).question).toBe("Why\nthis?");
  expect(await parkQuestion(me, "l", question)).toBe(ref);
  // A second try with other words says which ones it sent before.
  expect(await parkQuestion(me, "l", { ...question, question: "Why that?" }, "Why\r\nthis?")).toBe(ref);
  expect(await only()).toMatchObject({ ref, question: "Why that?" });
  // Another learner cannot take it over.
  await expect(parkQuestion(await newLearner(), "l", question)).rejects.toThrow("could not be parked");
  await expect(parkQuestion(me, "l", about("queue", " \n "))).rejects.toThrow("needs words");
});

test("parking other words under the same id never replaces what is there unseen", async () => {
  const question = about("queue");
  const ref = await parkNew(me, "l", question);
  expect(await parkQuestion(me, "l", { ...question, question: "From another tab" })).toBeNull();
  expect(await parkQuestion(me, "l", { ...question, question: "From another tab" }, "Never saved")).toBeNull();
  await answerInOwnWords(me, question.id, "So", null);
  expect(await parkQuestion(me, "l", { ...question, question: "Too late" }, "Why?")).toBeNull();
  expect(await parkQuestion(me, "l", question)).toBe(ref);
  expect(await only()).toMatchObject({ question: "Why?", ownAnswer: "So" });
});

test("an open question can be reworded and removed, an answered one cannot", async () => {
  const [first, second] = [about("queue"), about("first")];
  await parkQuestion(me, "l", first);
  await parkQuestion(me, "l", second);
  expect(await rewordQuestion(me, first.id, "How?", "Why?")).toBe(true);
  const stranger = await newLearner();
  expect(await rewordQuestion(stranger, first.id, "Mine", "How?")).toBe(false);
  await removeQuestion(stranger, first.id);
  expect(await removeQuestion(me, second.id)).toBe(true);
  expect(await removeQuestion(me, second.id)).toBe(true);
  expect(await countQuestions(me)).toEqual({ open: 1, answered: 0 });
  expect(await answerInOwnWords(me, first.id, "Like\n<b>this</b>", null)).toBe(true);
  expect(await countQuestions(me)).toEqual({ open: 0, answered: 1 });
  expect(await rewordQuestion(me, first.id, "Late", "How?")).toBe(false);
  expect(await removeQuestion(me, first.id)).toBe(false);
  expect(await only()).toMatchObject({ question: "How?", ownAnswer: "Like\n<b>this</b>", answer: null });
  expect(await answerInOwnWords(me, second.id, "Gone", null)).toBe(false);
});

test("what another tab saved since is not overwritten, and the same words twice are fine", async () => {
  const { id, ...rest } = about("queue");
  await parkQuestion(me, "l", { id, ...rest });
  expect(await rewordQuestion(me, id, "From one tab", "Why?")).toBe(true);
  expect(await rewordQuestion(me, id, "From one tab", "Why?")).toBe(true);
  expect(await rewordQuestion(me, id, "From the other", "Why?")).toBe(false);
  expect((await only()).question).toBe("From one tab");
  expect(await rewordQuestion(me, id, "From the other", "From one tab")).toBe(true);
  expect(await answerInOwnWords(me, id, "One\r\nanswer", null)).toBe(true);
  expect(await answerInOwnWords(me, id, "One\nanswer", null)).toBe(true);
  expect(await answerInOwnWords(me, id, "Another answer", null)).toBe(false);
  expect((await only()).ownAnswer).toBe("One\nanswer");
  expect(await answerInOwnWords(me, id, "Another answer", "One\r\nanswer")).toBe(true);
});

test("all questions come with those of lessons that cannot be read", async () => {
  await parkQuestion(me, "l", about("queue"));
  await nextMoment();
  await parkQuestion(me, "gone", aboutStep("One"));
  const asked: string[][] = [];
  const all = await getAllQuestions(me, (ids) => {
    asked.push(ids);
    return Promise.resolve(new Map([["l", now]]));
  });
  expect(asked).toEqual([["l", "gone"]]);
  expect(all).toMatchObject([{ lessonId: "l", step: 0 }, { lessonId: "gone", step: null }]);
});

test("an answer is taken in, corrected, and stands beside the learner's own", async () => {
  const question = about("queue");
  const ref = await parkNew(me, "l", question);
  await answerInOwnWords(me, question.id, "My words", null);
  const sources = ["The Sample Handbook", "https://example.com/queue?a=1"];
  expect(await takeAnswer(me, file(ref, { sources }))).toEqual({ ok: true });
  expect(await only()).toMatchObject({
    ownAnswer: "My words",
    answer: {
      html: '<p dir="auto">Because of <strong>order</strong>.</p>\n',
      markdown: "Because of **order**.",
      sources: [{ title: "The Sample Handbook", url: null }, { title: sources[1], url: sources[1] }],
    },
  });
  expect(await takeAnswer(me, file(ref, { answer: "Better.", question: "Reworded since" }))).toEqual({ ok: true });
  expect(await only()).toMatchObject({ ownAnswer: "My words", answer: { html: '<p dir="auto">Better.</p>\n', sources: [] } });
});

test.each<[string, object]>([
  ["HTML", { answer: "See <img src=x onerror=alert(1)>" }],
  ["HTML", { answer: "<script>alert(1)</script>" }],
  ["HTML", { answer: "&lt;script&gt;alert(1)&lt;/script&gt;" }],
  ["link", { answer: "[press](https://evil.example)" }],
  ["link", { answer: "[press](javascript:alert(1))" }],
  ["link", { answer: "[press][1]\n\n[1]: https://evil.example" }],
  ["link", { answer: "<https://evil.example>" }],
  ["link", { answer: "Go to https://evil.example now" }],
  ["link", { answer: "![x](data:image/png;base64,aaaa)" }],
  ["250|200 words", { answer: "word ".repeat(300) }],
  ["4000", { answer: "x".repeat(1_000_000) }],
  ["invisible", { answer: "a\u202eb" }],
  ["invisible", { answer: "a\u{e0101}b" }],
  ["invisible", { answer: "a\u3164b" }],
  ["invisible", { answer: "a\u2028b" }],
  ["invisible", { answer: "a\u200cb" }],
  ["invisible", { sources: ["A\u202ebook"] }],
  ["HTML", { answer: "a&#x202e;b" }],
  ["HTML", { answer: "a&#8203;b" }],
  ["HTML", { answer: "a&shy;b" }],
  ["too large", { answer: `|${"a|".repeat(600)}\n|${"-|".repeat(600)}\n${"|\n".repeat(700)}` }],
  ["empty", { answer: " \n" }],
  ["sources", { sources: ["http://example.com"] }],
  ["sources", { sources: ["javascript:alert(1)"] }],
  ["sources", { sources: ["https://someone:word@example.com"] }],
  ["sources", { sources: Array(11).fill("A book") }],
  ["field", { extra: 1 }],
  ["version", { version: 2 }],
  ["lesson", { lesson: "other" }],
])("an answer with a bad %s is refused and nothing changes: %j", async (reason, change) => {
  const ref = await parkNew(me, "l", about("queue"));
  const taken = await takeAnswer(me, file(ref, change));
  expect(taken).toEqual({ ok: false, reason: expect.stringMatching(new RegExp(reason)) as string });
  expect((await only()).answer).toBeNull();
});

test("no answer goes to an unknown ref, or to somebody else's question", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  expect(await takeAnswer(await newLearner(), file(ref))).toMatchObject({ ok: false });
  expect(await takeAnswer(me, file("q00000"))).toMatchObject({ ok: false });
  expect(await takeAnswer(me, "oops")).toMatchObject({ ok: false });
  expect((await only()).answer).toBeNull();
});

test("code in an answer may show tags and addresses, as text", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  const answer = "# Tags\n\nWrite `<b>` and:\n\n```html\n<script src=\"https://example.com\"></script>\n```\n\nThen 1 < 2 and a[0] > 1.";
  expect(await takeAnswer(me, file(ref, { answer }))).toEqual({ ok: true });
  const { html } = (await only()).answer ?? { html: "" };
  expect(html).toContain("&lt;script src=&quot;https://example.com&quot;&gt;");
  expect(html).not.toMatch(/<(?:script|a|img|h1)\b/);
});

test("what is saved is made safe again when it is shown", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  const { parkedQuestion } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const answer = "[x](javascript:alert(1)) <img src=x onerror=alert(1)> ![y](https://evil.example/pixel)";
  await (await getDb()).update(parkedQuestion).set({ answer, sources: ["javascript:alert(1)"] }).where(eq(parkedQuestion.ref, ref));
  const shown = (await only()).answer;
  expect(shown?.html.match(/<[^>]*>/g)).toEqual(['<p dir="auto">', "</p>"]);
  expect(shown?.sources).toEqual([{ title: "javascript:alert(1)", url: null }]);
});

test("the signs that Persian and emoji are written with are taken", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  const answer = "این\u200cطور می\u200cشود API\u200cها 👩\u200d💻 ❤\ufe0f 1\ufe0f\u20e3 👍🏽";
  expect(await takeAnswer(me, file(ref, { answer }))).toEqual({ ok: true });
  expect((await only()).answer?.html).toBe(`<p dir="auto">${answer}</p>\n`);
});

test("a non-joiner after bold and code is taken and shown", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  expect(await takeAnswer(me, file(ref, { answer: "**کتاب**\u200cها و `API`\u200cها" }))).toEqual({ ok: true });
  expect((await only()).answer?.html).toMatch(/<strong>کتاب<\/strong>\u200cها و <code[^>]*>API<\/code>\u200cها/);
});

test("hidden signs and a huge table that got saved anyway are not shown", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  const { parkedQuestion } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const save = async (answer: string) => (await getDb()).update(parkedQuestion).set({ answer, sources: ["A\u202ebook"] }).where(eq(parkedQuestion.ref, ref));
  await save("a&#x202e;b&#8203;c\u3164d");
  expect((await only()).answer).toEqual({ html: '<p dir="auto">abcd</p>\n', markdown: "a&#x202e;b&#8203;cd", sources: [{ title: "Abook", url: null }] });
  await save(`|${"a|".repeat(600)}\n|${"-|".repeat(600)}\n${"|\n".repeat(700)}`);
  const { html = "" } = (await only()).answer ?? {};
  expect(html.length).toBeLessThan(10_000);
  expect(html).not.toContain("<table");
});

test("an answer with a Templater command is refused", async () => {
  const ref = await parkNew(me, "l", about("queue"));
  for (const answer of ["Run <%* x %>", "`<% x %>`"]) expect(await takeAnswer(me, file(ref, { answer })), answer).toMatchObject({ ok: false });
  expect((await only()).answer).toBeNull();
});

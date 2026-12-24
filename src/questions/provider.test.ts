import { beforeEach, expect, test, vi } from "vitest";
import { stubEnv } from "../../tests/support/env";
import type { AskedQuestion } from "./index";

const chat = "sample_answers_bot";
beforeEach(() => { vi.resetModules(); });

async function ask(change: Partial<AskedQuestion> = {}) {
  stubEnv({ ASK_TELEGRAM_CHAT: chat });
  const { getAnswerProvider } = await import("./index");
  const asked = await getAnswerProvider()?.ask({
    ref: "q7f3a2",
    question: "Why does the first one win?",
    quote: "A queue serves whoever came first.",
    lesson: { id: "how-queues-work", title: "How queues work" },
    step: { number: 2, title: "First come, first served" },
    ...change,
  });
  if (!asked) throw new Error("There is no provider.");
  return { ...asked, typedIn: new URL(asked.url).searchParams.get("text") ?? "" };
}

test("without a chat there is nobody to ask", async () => {
  stubEnv({ ASK_TELEGRAM_CHAT: "" });
  const { getAnswerProvider } = await import("./index");
  expect(getAnswerProvider()).toBeNull();
});

test("the link opens the chat with the question, its quote, its place and its ref", async () => {
  const { url, text, typedIn, isShortened } = await ask();
  expect(isShortened).toBe(false);
  expect(url).toMatch(/^https:\/\/t\.me\/sample_answers_bot\?text=Why%20does%20the%20first%20one%20win%3F%0A/);
  expect(typedIn).toBe(
    "Why does the first one win?\n\n“A queue serves whoever came first.”\n\nLesson: How queues work (how-queues-work)\nStep 2: First come, first served\nref: q7f3a2",
  );
  expect(text).toBe(typedIn);
});

test("a question about a whole step has no quote, and a step that is gone has no number", async () => {
  expect((await ask({ quote: "", step: { number: null, title: "Gone" } })).typedIn).toBe(
    "Why does the first one win?\n\nLesson: How queues work (how-queues-work)\nStep: Gone\nref: q7f3a2",
  );
});

test("Persian, line breaks and signs of addresses arrive as they were written", async () => {
  const question = "چرا «صف» این‌طور است؟\nخط دوم & ?text=x #1 100% + ۲";
  const { typedIn } = await ask({ question, quote: "صف یعنی queue\nو بعد" });
  expect(typedIn.startsWith(`${question}\n\n“صف یعنی queue\nو بعد”\n`)).toBe(true);
});

test("a text that starts with @ gets a space in front", async () => {
  expect((await ask({ question: "@dataclass does what?" })).typedIn).toMatch(/^ @dataclass does what\?/);
});

test("a long quote is cut so that the link stays usable, and nothing else is", async () => {
  const { url, typedIn, text, isShortened } = await ask({ quote: "یک جمله‌ی بلند دربارهٔ صف. ".repeat(100).trim() });
  expect(url.length).toBeLessThanOrEqual(4000);
  expect(url.length).toBeGreaterThan(3900);
  expect(typedIn).toMatch(/^Why does the first one win\?\n\n“یک جمله[^]*…”\n\nLesson: /);
  expect(typedIn).toMatch(/ref: q7f3a2$/);
  // Copy has the whole, and the page says so.
  expect(isShortened).toBe(true);
  expect(text).toContain(`“${"یک جمله‌ی بلند دربارهٔ صف. ".repeat(100).trim()}”`);
});

test("a question of 1,000 Persian letters is shortened in the link, says so, and is whole to copy", async () => {
  const question = "چ".repeat(1000);
  const { url, typedIn, text, isShortened } = await ask({ question, lesson: { id: "l", title: "صف ".repeat(80).trim() } });
  expect(url.length).toBeLessThanOrEqual(4000);
  expect(typedIn).not.toContain(question);
  expect(isShortened).toBe(true);
  expect(text).toBe(`${question}\n\n“A queue serves whoever came first.”\n\nLesson: ${"صف ".repeat(80).trim()} (l)\nStep 2: First come, first served\nref: q7f3a2`);
});

test("signs are never cut in half, also in a long question", async () => {
  for (const sign of ["👩‍👩‍👧", "🙂", "é"]) {
    const { url, typedIn } = await ask({ question: sign.repeat(1000), quote: "" });
    expect(url.length).toBeLessThanOrEqual(4000);
    expect(typedIn.split("…")[0]?.replaceAll(sign, "")).toBe("");
  }
  const { typedIn } = await ask({ question: "چ".repeat(1000), quote: "some words" });
  expect(typedIn).toMatch(/^چ+…\n\nLesson: /);
  await expect(ask({ quote: "half a sign \ud83d" })).resolves.toBeTruthy();
});

import { describe, expect, test } from "vitest";
import { quoteAt } from "@/text";
import { quoteFinder } from "./index";

const steps = (...texts: [title: string, text: string][]) => texts.map(([title, text]) => ({ title, text }));

/** Marks the nth time these words are in the step, and finds them in the lesson as it is afterwards. */
function refind(before: [string, string], words: string, after: [string, string][], nth = 1): string | null {
  const [title, text] = before;
  let from = -1;
  for (let i = 0; i < nth; i++) from = text.indexOf(words, from + 1);
  if (from < 0) throw new Error("These words are not in the text.");
  const place = quoteFinder(steps(...after))(quoteAt(title, text, from, from + words.length));
  if (!place) return null;
  const found = after[place.step]?.[1] ?? "";
  return `${place.step}: ${found.slice(0, place.from)}[${found.slice(place.from, place.to)}]${found.slice(place.to)}`;
}

const queue = "A queue serves whoever came first. Things join at the back of the queue and leave from the front.";

test("an unchanged text gives the very same place", () => {
  expect(refind(["One", queue], "whoever came first", [["One", queue]])).toBe(
    "0: A queue serves [whoever came first]. Things join at the back of the queue and leave from the front.",
  );
});

describe("repeated text", () => {
  test("the text around it tells equal quotes apart", () => {
    expect(refind(["One", queue], "queue", [["One", queue]])).toContain("A [queue] serves");
    expect(refind(["One", queue], "queue", [["One", queue]], 2)).toContain("of the [queue] and");
  });
  test("also after a sentence came before it", () => {
    const now = `The queue is an old idea. ${queue}`;
    expect(refind(["One", queue], "queue", [["One", now]], 2)).toContain("of the [queue] and");
  });
  test("its own step goes before another with the same words", () => {
    expect(refind(["Two", queue], "Things join at the back", [["One", queue], ["Two", queue]])).toMatch(/^1: /);
  });
  test("a whole sentence that stands twice keeps to its own neighbours", () => {
    const twice = "Small steps win. Never skip the tests in a hurry. Then rest. Never skip the tests in a hurry. Then stop.";
    expect(refind(["One", twice], "Never skip the tests in a hurry.", [["One", `First. ${twice}`]], 2)).toContain("rest. [Never");
  });
});

test("text over bold, code and links is plain text by then, also with signs and code", () => {
  const text = "Call items.pop(0) & check `a < b`: it moves every other item of the list.";
  expect(refind(["One", text], "items.pop(0) & check `a < b`", [["One", `Now: ${text}`]])).toContain("Call [items.pop(0) & check `a < b`]:");
});

test("Persian and mixed text", () => {
  const text = "صف یعنی queue و هر کس زودتر بیاید زودتر می‌رود.";
  expect(refind(["ف", text], "زودتر", [["ف", `${text} تمام.`]], 2)).toContain("بیاید [زودتر] می‌رود");
  expect(refind(["ف", text], "queue و هر", [["ف", `سلام. ${text}`]])).toContain("یعنی [queue و هر] کس");
});

test("white space does not count", () => {
  const now = "A  queue serves\nwhoever\n\tcame   first. Things join at the back of the queue and leave from the front.";
  expect(refind(["One", queue], "serves whoever came first", [["One", now]])).toContain("[serves\nwhoever\n\tcame   first].");
  expect(refind(["One", now], "serves\nwhoever\n\tcame   first", [["One", queue]])).toContain("[serves whoever came first].");
});

test("but two words are not one", () => {
  expect(refind(["One", "The result is now here for all of us to see."], "now here", [["One", "The result is nowhere for all of us to see."]])).toBeNull();
});

describe("a step that changed", () => {
  test("renamed", () => {
    expect(refind(["One", queue], "queue", [["Start", "Nothing here."], ["Uno", queue]])).toMatch(/^1: A \[queue\] serves/);
  });
  test("split in two", () => {
    const [first = "", second = ""] = queue.split(/(?<=first\.) /);
    const now: [string, string][] = [["One", first], ["And the back", second]];
    expect(refind(["One", queue], "leave from the front", now)).toContain("1: Things join at the back of the queue and [leave from the front].");
    expect(refind(["One", queue], "whoever", now)).toContain("0: A queue serves [whoever]");
  });
  test("a paragraph moved to another step together with its neighbour", () => {
    const paragraph = "Things join at the back and leave from the front.";
    const now: [string, string][] = [["One", "Gone."], ["Two", `Else. A line before it. ${paragraph}`]];
    expect(refind(["One", `A line before it. ${paragraph} After it.`], paragraph, now)).toBe(`1: Else. A line before it. [${paragraph}]`);
  });
});

describe("a sentence that stands twice, when the marked one is deleted", () => {
  const sentence = "Never skip the tests, however small the change may be.";
  const marked = `A plan comes first. ${sentence} That is all for now.`;
  test("is found in the same step, though nothing around it matches", () => {
    const other = `Later on we say again: ${sentence} Good night.`;
    expect(refind(["One", `${marked}\n${other}`], sentence, [["One", other]])).toBe(`0: Later on we say again: [${sentence}] Good night.`);
  });
  test("is not taken from another step", () => {
    const now: [string, string][] = [["One", "A plan comes first."], ["Two", `Later on we say again: ${sentence} Good night.`]];
    expect(refind(["One", marked], sentence, now)).toBeNull();
  });
});

describe("text that is gone is not found, and never moves to other words", () => {
  test("a deleted paragraph", () => {
    expect(refind(["One", `${queue}\nA stack is the other way round.`], "A stack is the other way round.", [["One", queue]])).toBeNull();
  });
  test("a word whose paragraph is gone, though the word stands elsewhere", () => {
    const text = "Every worker takes one job from the queue.\nA stack turns that order round, unlike a queue does.";
    const now: [string, string][] = [["One", "Every worker takes one job from the queue."], ["Two", "What else can a queue do?"]];
    expect(refind(["One", text], "queue", now, 2)).toBeNull();
  });
  test("a word that is now only a part of another word", () => {
    expect(refind(["One", "We say that the cat sat on the mat."], "cat", [["One", "We say that the catalogue sat on the mat."]])).toBeNull();
  });
  test("a part of a word that was marked as such is still found", () => {
    expect(refind(["One", "We say that the catalogue is long."], "cat", [["One", "Now we say that the catalogue is long."]])).toContain("[cat]alogue");
  });
  test("a changed word inside the quote", () => {
    expect(refind(["One", queue], "whoever came first", [["One", queue.replace("first", "last")]])).toBeNull();
  });
  test("the only word of a step is not looked for in the middle of others", () => {
    expect(refind(["One", "queue"], "queue", [["One", "Gone."], ["Two", queue]])).toBeNull();
    expect(refind(["One", "queue"], "queue", [["Uno", "queue"]])).toBe("0: [queue]");
  });
  test("an empty quote", () => {
    expect(quoteFinder(steps(["One", queue]))({ stepTitle: "One", quote: " ", before: "", after: "" })).toBeNull();
  });
});

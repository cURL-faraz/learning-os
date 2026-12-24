import { expect, test } from "vitest";
import { hasWord, markWords, prepare, showWords, wordsOf } from "./index";

const has = (text: string, query: string) => wordsOf(query).every((word) => hasWord(prepare(text), word));
const marked = (text: string, query: string) => markWords(prepare(text), wordsOf(query)).flatMap(({ text, isMatch }) => (isMatch ? text : []));

test("words are found in any order, whatever their capitals and accents", () => {
  expect(has("A Queue serves whoever came first.", "first queue")).toBe(true);
  expect(has("A Queue serves whoever came first.", "first stack")).toBe(false);
  expect(has("Le café naïve", "CAFE naive")).toBe(true);
  expect(has("cafe", "Café")).toBe(true);
  expect(wordsOf("  a  b A ")).toEqual(["a", "b"]);
});

test("Persian is found however its letters, digits, vowel signs and half spaces are written", () => {
  expect(has("کتابِ عربی می‌شود ۱۲", "كتاب عربي میشود 12")).toBe(true);
  expect(has("می‌شود", "می شود")).toBe(true);
  expect(has("آخرِ صـــف", "اخر صف")).toBe(true);
  expect(marked("این می‌شود، نه؟", "میشود")).toEqual(["می‌شود"]);
});

test("what is marked is what was written, with its accents", () => {
  expect(marked("A Cafe\u0301 and a CAFÉ", "cafe")).toEqual(["Cafe\u0301", "CAFÉ"]);
  expect(marked("one two one", "one")).toEqual(["one", "one"]);
  expect(marked("aaaa", "aa")).toEqual(["aaaa"]);
  expect(marked("😀 ﬁne 𝐀", "fi a")).toEqual(["ﬁ", "𝐀"]);
  const pieces = markWords(prepare("a <b>x</b> & y"), wordsOf("x"));
  expect(pieces.map(({ text }) => text).join("")).toBe("a <b>x</b> & y");
});

test("a long text shows each word with the words around it", () => {
  const filler = "some other words that stand here ".repeat(10);
  const shown = showWords(prepare(`${filler}the QUEUE is fair ${filler}and the stack is not ${filler}`), wordsOf("queue stack"));
  expect(shown.filter(({ isMatch }) => isMatch).map(({ text }) => text)).toEqual(["QUEUE", "stack"]);
  const text = shown.map(({ text }) => text).join("");
  expect(text).toMatch(/^… .*the QUEUE is fair.* … .*and the stack is not.* …$/);
  expect(text.length).toBeLessThan(300);
  for (const word of text.split(" ")) expect(`${filler}the QUEUE is fair and stack not …`).toContain(word);
  expect(showWords(prepare("Short."), ["none"])).toEqual([{ text: "Short.", isMatch: false }]);
});

test("other ways to write a word are the same word", () => {
  for (const [text, query] of [["می شود", "می\u200cشود"], ["می\u200cشود", "می شود"], ["میشود", "می\u200cشود"], ["خانۀ من", "خانه"], ["خانه", "خانۀ"], ["مسئله", "مساله"], ["مساله", "مسئله"], ["مسأله", "مسئله"], ["رئیس", "رییس"], ["رییس", "رئیس"], ["مسئول", "مسؤول"], ["Straße", "strasse"], ["strasse", "Straße"]] as const) {
    expect(has(text, query), `${query} in ${text}`).toBe(true);
  }
  expect(marked("این می شود.", "می\u200cشود")).toEqual(["می شود"]);
  expect(marked("Die Straße", "strasse")).toEqual(["Straße"]);
  expect(has("(a+b) [c]", "(a+ [c")).toBe(true);
});

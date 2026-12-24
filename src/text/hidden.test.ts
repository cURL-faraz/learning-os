import { expect, test } from "vitest";
import { withoutHidden } from "./hidden";

// The exchange's own check copies this rule: keep it and its tests in step.

const joiner = "\u200c";

test.each([
  ["after an English term", `API${joiner}ها`],
  ["after a closing quote mark", `«کتاب»${joiner}ها`],
  ["after digits", `20${joiner}ساله`],
  ["after bold", `**کتاب**${joiner}ها`],
  ["after bold, as HTML", `<strong>کتاب</strong>${joiner}ها`],
  ["after code", `\`API\`${joiner}ها`],
  ["after code, as HTML", `<code>API</code>${joiner}ها`],
  ["inside a word", `می${joiner}شود`],
  ["after a vowel mark", `کتابِ${joiner}من`],
  ["before an English term", `نیم${joiner}API`],
  ["at the end of a word", `نه${joiner} و`],
])("one non-joiner stays %s", (_where, text) => {
  expect(withoutHidden(text)).toBe(text);
});

test.each([
  ["between Latin letters", `a${joiner}b`, "ab"],
  ["between Latin letters, with Persian elsewhere", `a${joiner}b کتاب`, "ab کتاب"],
  ["two in a word", `می${joiner}${joiner}شود`, "میشود"],
  ["two after an English term", `API${joiner}${joiner}ها`, "APIها"],
  ["many", `کتاب${joiner.repeat(20)}ها`, "کتابها"],
  ["a run with other hidden signs", `کتاب${joiner}\u200b${joiner}ها`, "کتابها"],
  ["a run with joiners", `می${joiner}\u200d${joiner}\u200dشود`, "میشود"],
  ["beside a hidden sign that counts as Arabic", `a${joiner}\u061cb`, "ab"],
])("a non-joiner goes: %s", (_what, text, shown) => {
  expect(withoutHidden(text)).toBe(shown);
});

test("emoji keep the signs that make them one picture", () => {
  const text = "👩\u200d💻 ❤\ufe0f 1\ufe0f\u20e3 👍🏽";
  expect(withoutHidden(text)).toBe(text);
  expect(withoutHidden("a\u200db c\ufe0f \u202ed\u3164")).toBe("ab c d");
});

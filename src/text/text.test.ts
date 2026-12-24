import { describe, expect, test } from "vitest";
import { lastWords, markHtml, quoteAt, readText, type Highlighted } from "./index";

const step = (core: string[], hood: string | null = null) => ({
  core: core.flatMap((html) => [{ kind: "text" as const, html }, { kind: "scene" as const }]),
  underTheHood: hood === null ? null : { html: hood },
});
const oneBlock = (html: string, highlights: Highlighted[]) => {
  const [block] = readText(step([html])).core[0] ?? [];
  if (!block) throw new Error("There is no block.");
  return markHtml(block, highlights);
};
const idea = (from: number, to: number, id = "a", label = "Key idea"): Highlighted => ({ id, from, to, look: "key-idea", label });
const open = (id: string, rest = "") => `<mark data-marks="${id}" data-look="key-idea"${rest}>`;
const whole = (id: string) => open(id, ' tabindex="0" data-start="Key idea" data-end');

test("a step's text is its blocks, part after part, with what is under the hood last", () => {
  const { text, core, underTheHood } = readText(
    step(['<p dir="auto">A <strong>queue</strong> &amp; a &lt;b&gt;<br>\nline</p>\n<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n', "<p>After.</p>\n"], "<hr>\n<p>Deep.</p>\n"),
  );
  expect(text).toBe("A queue & a <b>\nline\n\none\ntwo\n\nAfter.\n\nDeep.");
  expect(core.map((blocks) => blocks?.length)).toEqual([2, undefined, 1, undefined]);
  for (const block of [...core.flatMap((blocks) => blocks ?? []), ...underTheHood]) expect(text.slice(block.from, block.to)).toBe(block.text);
  expect(underTheHood.map(({ text }) => text)).toEqual(["", "Deep."]);
});

test("a quote takes some of the text around it", () => {
  const text = `${"x".repeat(100)} here ${"y".repeat(100)}`;
  expect(quoteAt("T", text, 101, 105)).toEqual({ stepTitle: "T", quote: "here", before: `${"x".repeat(63)} `, after: ` ${"y".repeat(63)}` });
});

test("a block without a highlight stays as it is", () => {
  expect(oneBlock("<p>A &amp; b</p>", [idea(10, 20)])).toBe("<p>A &amp; b</p>");
});

test("a highlight counts an escaped character as one", () => {
  expect(oneBlock("<p>a &amp; &lt;b&gt; c</p>", [idea(2, 7)])).toBe(`<p>a ${whole("a")}&amp; &lt;b&gt;</mark> c</p>`);
});

test("a highlight over bold, code and a link is one piece in each", () => {
  const html = '<p>one <strong>two</strong> <code>th</code><a href="https://example.com/?a=1&amp;b=2">ree</a></p>';
  expect(oneBlock(html, [idea(2, 12)])).toBe(
    `<p>on${open("a", ' tabindex="0" data-start="Key idea"')}e </mark><strong>${open("a")}two</mark></strong>${open("a")} </mark>` +
      `<code>${open("a")}th</mark></code><a href="https://example.com/?a=1&amp;b=2">${open("a", " data-end")}re</mark>e</a></p>`,
  );
});

test("where highlights overlap, the shorter one shows and both are named", () => {
  const nested = oneBlock("<p>abcdef</p>", [idea(0, 6, "long"), { id: "short", from: 2, to: 4, look: "example", label: "Example" }]);
  expect(nested).toBe(
    `<p>${open("long", ' tabindex="0" data-start="Key idea"')}ab</mark>` +
      '<mark data-marks="short long" data-look="example" tabindex="0" data-start="Example" data-end>cd</mark>' +
      `${open("long", " data-end")}ef</mark></p>`,
  );
});

test("the space between blocks is never wrapped, but a space between two words is", () => {
  const list = "<ul>\n<li>\n<p>a</p>\n</li>\n<li><strong>b</strong>\n<em>c</em></li>\n</ul>";
  const marked = oneBlock(list, [idea(0, 100)]);
  expect(marked).toMatch(/^<ul>\n<li>\n<p><mark[^>]*>a<\/mark><\/p>\n<\/li>\n<li><strong>/);
  expect(marked).toMatch(/<\/strong><mark[^>]*>\n<\/mark><em>/);
});

describe("the end of a paragraph", () => {
  const end = (text: string, from = 0) => text.slice(lastWords(text, { from, to: text.length }, 10));
  test("is whole words, or all of a short one", () => {
    expect(end("one two three four")).toBe("three four");
    expect(end("one two threefour")).toBe("threefour");
    expect(end("short")).toBe("short");
    expect(end("before. short", 8)).toBe("short");
  });
  test("never starts inside a sign made of several characters", () => {
    const family = "👨‍👩‍👧";
    expect(end(family.repeat(5))).toBe(family);
    expect(end("🎉".repeat(5) + "x")).toBe("🎉".repeat(4) + "x");
    expect(end(`words before ${family.repeat(3)}`)).toBe(family);
    expect(end("🏴󠁧󠁢󠁥󠁮󠁧󠁿")).toBe("🏴󠁧󠁢󠁥󠁮󠁧󠁿");
  });
});

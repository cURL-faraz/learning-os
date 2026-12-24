import MarkdownIt from "markdown-it";
import { expect, test } from "vitest";
import { codeBlock, escapeMarkdown, readForeignMarkdown, rewriteMarkdown } from "./index";

const hostile = [
  "# A heading\n\nand text\n\n###### Small",
  "---\ntitle: mine\n---\n\ntext",
  "a [[link]] and ![[embed]] and [text](https://example.com/a_b) and [^1]\n\n[^1]: note",
  "<script>alert(1)</script>\n\n<!-- open\n\n<div>",
  "%% hidden\n\n==marked== $x$ $$\n\n#tag and a#b, ^block-id",
  "```python\nprint(1)",
  "````\n```\ninner\n```\n````",
  "~~~dataviewjs\ndv.pages()\n~~~",
  "- one\n- two\n  1. three\n  2. four\n\n     more\n\n- [ ] five",
  "3. three\n4. four\n\nnot a list:\n1986\\. A year\n\\- dash\n\\+ plus",
  "> quoted\n>\n> > deeper\n\nafter",
  "**bold** and *lean* and ***both*** and ~~gone~~ and `code` and `` a ` b `` and ` `` ` and snake_case_name _x_",
  "| a | b |\n|---|---|\n| `x\\|y` | c \\| d |",
  "one\ntwo  \nthree\\\nfour",
  "صف یعنی `queue` و **همان جمله**\n\n- یک\n- دو",
  "a &amp; b &lt;c&gt; \\* \\\\ \\` 5 < 6 > 4",
  "Title\n===\n\nOther\n---",
  "    indented code\n\ntext",
  "- ```\n  code in an item\n  ```\n\n- second",
  "***\n\n* * *",
  "",
];

test.each(hostile)("%j reads the same after it is written again", (text) => {
  const htmlOf = (markdown: string) => readForeignMarkdown(markdown).html.replaceAll("\n</code>", "</code>");
  // Languages that a plugin may run are left out.
  expect(htmlOf(rewriteMarkdown(text))).toBe(htmlOf(text).replace(' class="language-dataviewjs"', ""));
});

/** Reads as a file is read, with everything that Markdown can do. */
const open = (markdown: string) => new MarkdownIt({ html: true, linkify: false }).render(markdown);
/** What is left once each escaped sign and all code are taken out. */
const live = (markdown: string) => markdown.replace(/^(`{3,}).*\n[^]*?\n\1$/gm, "").replace(/\\[^\w\s]/g, "").replace(/(`+)[^`][^]*?\1/g, "");

test.each(hostile)("%j brings no HTML, links or signs of Obsidian into the file", (text) => {
  for (const written of [rewriteMarkdown(text), escapeMarkdown(text)]) {
    expect(open(written)).not.toMatch(/<(script|div|a|img)\b|<!--/);
    expect(live(written)).not.toMatch(/\[\[|%%|==|\$|\[\^|<|(^|\s)#\w|\^/);
    // Whatever comes after stands on its own.
    expect(open(`${written}\n\n## Next`)).toMatch(/<h2>Next<\/h2>\n$/);
  }
});

test.each(hostile)("%j as plain text shows exactly what was written", (text) => {
  const shown = open(escapeMarkdown(text)).replace(/<br>|<\/?p>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
  const words = (value: string) => value.replace(/\s+/g, " ").trim();
  expect(words(shown)).toBe(words(text));
});

test("inline code that a plugin would run becomes text", () => {
  expect(rewriteMarkdown("`$= dv.current()` and `= this.file`")).toBe("\\$= dv.current() and = this.file");
});

test("a code block ends where its code ends", () => {
  expect(codeBlock("a = '```'\n````\n", "python")).toBe("`````python\na = '```'\n````\n`````");
  expect(codeBlock("x", "dataview")).toBe("```\nx\n```");
});

test("no Templater command is left, in text or in code", () => {
  const command = "<%* tp.x() %>";
  for (const text of [command, `\\<\\%* tp.x() %>`, `&lt;%* x %>`, `<\u200b%* x %>`, `**<**%`, `\`${command}\``, `\`\`\`js\n${command}\n\`\`\``, `| a |\n|---|\n| ${command} |`, `# ${command}`, "    <%= x %>"]) {
    for (const written of [rewriteMarkdown(text), escapeMarkdown(text), codeBlock(text, "js")]) expect(written, text).not.toContain("<%");
  }
  expect(codeBlock("a = '<% b %>'")).toBe("```\na = '< % b %>'\n```");
  expect(open(escapeMarkdown(command))).toContain("&lt;%* tp.x() %&gt;");
});

test("signs that cannot be seen do not come in, nor put others together", () => {
  expect(rewriteMarkdown("a&#x202e;b `c\u202ed`")).toBe("ab `cd`");
  expect(escapeMarkdown("می\u200cشود\u202e")).toBe("می\u200cشود");
  expect(rewriteMarkdown("=&#x200b;=x=&#x200b;=")).toBe("\\=\\=x\\=\\=");
  expect(codeBlock("``\u200b`\nout", "js")).toBe("````js\n```\nout\n````");
});

test("headings follow the one above them, without a gap", () => {
  expect(rewriteMarkdown("## One\n\n#### Two\n\n# Three", 2)).toBe("### One\n\n#### Two\n\n### Three");
  expect(rewriteMarkdown("# One")).toBe("#### One");
  expect(readForeignMarkdown("## One\n\n#### Two", 2).html.match(/<h\d/g)).toEqual(["<h3", "<h4"]);
  expect(readForeignMarkdown("## One").html).toContain("<p");
});

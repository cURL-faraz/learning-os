import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lessonSchema, parseLesson, type Part } from "./index";

const file = "Lessons/sample/lesson.md";
const header = `---
id: sample
title: Sample
summary: One sentence.
timeBox: 10
difficulty: 1
outcome: Something you can do.
sources:
  - id: handbook
    title: Handbook
    kind: book
---
`;
const headerLines = 12;
const fence = (type: string, yaml: string) => `\`\`\`los:${type}\n${yaml}\n\`\`\`\n`;

function parse(body: string) {
  return parseLesson(header + body, file);
}
function lessonOf(body: string) {
  const { value, problems } = parse(body);
  expect(problems).toEqual([]);
  if (!value) throw new Error("no lesson");
  return value;
}
/** Problems as "line severity message", with lines counted from the end of the header. */
function report(body: string) {
  return parse(body).problems.map(
    ({ line, severity, message }) => `${line - headerLines} ${severity} ${message}`,
  );
}
const htmlOf = (parts: Part[] = []) => parts.map((part) => (part.kind === "text" ? part.html : "")).join("");
const html = (markdown: string) => htmlOf(lessonOf(`## Step\n\n${markdown}`).steps[0]?.core);

test("the spec's example gives ordered steps with their three layers and blocks", () => {
  const spec = readFileSync("docs/spec/0001-first-lesson.md", "utf8");
  const example = /~~~markdown\n([\s\S]*?)\n~~~/.exec(spec)?.[1] ?? "";
  // The example shortens one address with "…", which is not a usable link.
  const { value, problems } = parseLesson(
    example.replace("https://…", "https://example.com"),
    "Lessons/what-is-a-token/lesson.md",
  );

  expect(problems).toEqual([]);
  expect(value).toMatchObject({
    id: "what-is-a-token",
    timeBox: 25,
    steps: [
      {
        title: "Step title",
        core: [{ kind: "text" }, { kind: "board", board: { id: "token-pipeline" } }],
        underTheHood: { html: '<p dir="auto">Folded text. Reading time is computed.</p>\n', readingMinutes: 1 },
        sources: [{ source: { id: "hands-on-llms", kind: "book" }, detail: "chapter 2, p. 38" }],
      },
      {
        title: "Another step",
        core: [{ kind: "scene", scene: { type: "tokenizer", props: { text: "unbelievable" } } }],
        underTheHood: null,
        sources: [],
      },
      { title: "Write it yourself", core: [{ kind: "exercise", exercise: { id: "merge-pair" } }] },
    ],
  });
});

test("the fixture lesson uses every block, and its result fits the public schema", () => {
  const path = "Lessons/how-queues-work/lesson.md";
  const { value, problems } = parseLesson(readFileSync(`fixtures/vault/${path}`, "utf8"), path);
  expect(problems).toEqual([]);
  expect(lessonSchema.parse(value)).toEqual(value);
  const parts = value?.steps.flatMap((step) => step.core) ?? [];
  expect(new Set(parts.map((part) => part.kind))).toEqual(
    new Set(["text", "board", "scene", "exercise", "question"]),
  );
  // Text around a block stays in the written order.
  expect(value?.steps[1]?.core.map((part) => part.kind)).toEqual(["text", "scene", "text"]);
});

test("spaces in scene text, options, answers and code are kept exactly", () => {
  const body = `## Step

Compare \` token\` and \`a  b\`.

${fence("scene", 'type: tokenizer\nprops: { text: "  a  b " }')}
${fence(
  "exercise",
  `id: e
title: E
prompt: P
starter: |
  def f():
      return  1
tests:
  - name: n
    code: |
      if True:
          assert f() == 1
solution: |
  x = "  "`,
)}
${fence("question", 'id: q\nkind: single\nprompt: P\noptions: ["  return x", "return x"]\nanswer: "  return x"\nexplanation: E\nnodes: []')}`;
  const [text, scene, exercise, question] = lessonOf(body).steps[0]?.core ?? [];
  expect(text).toMatchObject({
    html: '<p dir="auto">Compare <code dir="auto" data-short=""> token</code> and <code dir="auto" data-short="">a  b</code>.</p>\n',
  });
  expect(scene).toMatchObject({ scene: { props: { text: "  a  b " } } });
  expect(exercise).toMatchObject({
    exercise: {
      starter: "def f():\n    return  1\n",
      tests: [{ code: "if True:\n    assert f() == 1\n" }],
      hints: [],
      solution: 'x = "  "\n',
    },
  });
  expect(question).toMatchObject({ question: { options: ["  return x", "return x"], answer: "  return x" } });
});

test("Windows line endings and a byte order mark change nothing", () => {
  const text = `${header}## Step\n\nText.\n\n${fence("scene", "type: tokenizer\nprops:\n  text: a")}`;
  const windows = `\uFEFF${text.replaceAll("\n", "\r\n")}`;
  expect(parseLesson(windows, file)).toEqual(parseLesson(text, file));
});

test("Markdown gives tables, code blocks and a direction for each block", () => {
  expect(html("| a |\n|---|\n| سلام |")).toContain('<td dir="auto">سلام</td>');
  expect(html("```python\nx  < 1\n```")).toBe(
    '<pre dir="ltr" data-scrolls><code class="language-python">x  &lt; 1\n</code></pre>\n',
  );
  expect(html("- سلام\n\n  Second")).toBe(
    '<ul>\n<li dir="auto">\n<p>سلام</p>\n<p dir="auto">Second</p>\n</li>\n</ul>\n',
  );
  expect(html("### Smaller heading\n\n[docs](https://example.com/a)")).toBe(
    '<h3 dir="auto">Smaller heading</h3>\n<p dir="auto"><a href="https://example.com/a" target="_blank" rel="noopener noreferrer">docs</a></p>\n',
  );
});

test("raw HTML is shown as text, with a warning", () => {
  const { value, problems } = parse('## Step\n\n<img src=x onerror="alert(1)">\n\nfine: `<b>` and 1 < 2');
  expect(problems).toMatchObject([{ severity: "warning", line: headerLines + 3 }]);
  expect(htmlOf(value?.steps[0]?.core)).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
});

test.each([
  "[x](javascript:alert(1))",
  "[x](JaVaScRiPt:alert(1))",
  "[x](java&#115;cript:alert(1))",
  "[x](data:text/html,hi)",
  "[x](//example.com)",
  "[x](../../etc/passwd)",
  "<javascript:alert(1)>",
  "[x][y]\n\n[y]: javascript:alert(1)",
  "![x](../secret.png)",
  "![x](https://example.com/a.png)",
])("%s is refused", (markdown) => {
  const { value, problems } = parse(`## Step\n\n${markdown}`);
  expect(value).toBeUndefined();
  expect(problems.filter(({ severity }) => severity === "error")).toHaveLength(1);
  expect(problems[0]?.line).toBeGreaterThan(headerLines);
});

test("a file reports all its errors at once, each with its line and a fix", () => {
  const text = `---
id: other
title: 2024
timeBox: 0
difficulty: 4
colour: red
outcome: O
sources:
  - id: Bad Id
    title: T
    kind: blog
    url: javascript:alert(1)
---

## Step

${fence("exercise", "id: e\ntitle: T\nprompt: P\nstarter: ''\ntests:\n  - name: n\nsolution: S")}
${fence("question", 'id: q\nkind: single\nprompt: P\noptions: ["a", "a"]\nanswer: b\nnodes: []')}
${fence("scene", "type: tokenizer\nprops: { txt: a }")}
${fence("widget", "id: x")}`;
  const { value, problems } = parseLesson(text, file);
  expect(value).toBeUndefined();
  expect(problems.every((problem) => problem.file === file && problem.fix.length > 5)).toBe(true);
  expect(problems.map(({ line, message }) => `${line} ${message}`)).toEqual([
    '1 "summary" is missing.',
    '2 The id "other" does not match the name "sample".',
    '3 "title" must be text.',
    '4 "timeBox" is too small.',
    '5 "difficulty" is too big.',
    '6 Unknown field "colour".',
    '9 "id" must be an id: small letters, digits and single dashes.',
    '11 "kind" has an unknown value.',
    '12 "url" must be a full https:// address.',
    '23 "code" is missing.',
    '27 "explanation" is missing.',
    '31 Option "a" is there twice.',
    '32 The answer "b" is not one of the options.',
    '38 "text" is missing.',
    '38 Unknown field "txt".',
    '41 Unknown block "los:widget".',
  ]);
});

const sceneOf = (type: string, props: string) => fence("scene", `type: ${type}\nprops:\n${props.replace(/^/gm, "  ")}`);
const tokenizer = (props: string) => sceneOf("tokenizer", props);

test("the tokenizer scene takes a goal, a view or guesses beside its text", () => {
  const scenes = [
    'text: jam\ngoal: { text: " jam", message: "Well done.", spaceHint: "One space, in front." }',
    "text: jam\ngoal: { tokens: 1, message: Well done. }",
    "text: jam\nview: merges",
    'text: jam\nguesses:\n  - { label: Two spaces, text: "  ", explanation: They are one token. }\n  - { label: A date, text: 2001-02-03 }',
  ];
  for (const props of scenes) expect(report(`## Step\n\n${tokenizer(props)}`), props).toEqual([]);
});

test.each([
  ["text: jam\ngaol: { tokens: 1 }", '7 Unknown field "gaol".', "correct its name"],
  ["text: jam\ngoal: { tokens: 1, message: M, hint: H }", '7 Unknown field "hint".', "correct its name"],
  ["text: jam\ngoal: { tokens: 1 }", '7 "message" is missing.', 'Add "message:"'],
  ["text: jam\ngoal: { message: M }", "7 The goal has nothing to reach.", 'Add "text:"'],
  ["text: jam\ngoal: { text: a, tokens: 1, message: M }", "7 The goal has both a text and a token count.", "Keep one"],
  ["text: jam\ngoal: { text: jam, message: M }", "7 The goal is the same as the text the learner starts with.", "Change one"],
  ["text: jam\ngoal: { tokens: 0, message: M }", '7 "tokens" is too small.', "minimum is 1"],
  ["text: jam\nview: tokens", '7 "view" has an unknown value.', "Use one of: merges."],
  ["text: jam\nguesses: []", '7 "guesses" is too short.', "minimum is 1"],
  ["text: jam\nguesses:\n  - label: Digits\n    text: 12345", '9 "text" must be text.', 'Put quotes around it: "12345".'],
  ["text: jam\nguesses:\n  - label: Digits\n    text: ab\n    tokens: 2", '10 Unknown field "tokens".', "correct its name"],
  ['text: jam\nguesses: [{ label: Nothing, text: "" }]', '7 "text" is too short.', "minimum is 1"],
  [`text: jam\nguesses: [{ label: Long, text: ${"a".repeat(1001)} }]`, '7 "text" is too long.', "maximum is 1000 characters"],
  ["text: jam\nview: merges\ngoal: { tokens: 1, message: M }", '5 This scene has more than one of "goal", "view" and "guesses".', "own step"],
])("a wrong prop of the tokenizer scene names its fix (%#)", (props, message, fix) => {
  const { problems } = parse(`## Step\n\n${tokenizer(props)}`);
  expect(problems.map(({ line, message }) => `${line - headerLines} ${message}`)).toEqual([message]);
  expect(problems[0]?.fix).toContain(fix);
});

test("texts to compare and the cost of a history are plain data", () => {
  const scenes = [
    ["compare-texts", "texts:\n  - { label: English, text: Good morning. }\n  - { label: German, text: Guten Morgen. }"],
    ["compare-texts", 'texts: [{ label: One, text: a }, { label: Two, text: b }, { label: Yours, text: "" }]'],
    ["history-cost", "calls: 10\ntokensPerCall: 1000"],
    ["history-cost", "calls: 1\ntokensPerCall: 5000\nshortTokensPerCall: 250"],
  ] as const;
  for (const [type, props] of scenes) expect(report(`## Step\n\n${sceneOf(type, props)}`), props).toEqual([]);
});

const long = "a".repeat(1001);
test.each([
  ["compare-texts", "texts: [{ label: One, text: a }]", '6 "texts" is too short.', "minimum is 2"],
  ["compare-texts", "texts: [{ label: A, text: a }, { label: B, text: a }, { label: C, text: a }, { label: D, text: a }]", '6 "texts" is too big.', "maximum is 3"],
  ["compare-texts", "texts:\n  - { label: One, text: a }\n  - { label: One, text: b }", '8 The label "One" is there twice.', "own label"],
  ["compare-texts", `texts: [{ label: One, text: a }, { label: ${"b".repeat(31)}, text: b }]`, '6 "label" is too long.', "maximum is 30 characters"],
  ["compare-texts", `texts: [{ label: One, text: a }, { label: Two, text: ${long} }]`, '6 "text" is too long.', "maximum is 1000 characters"],
  ["compare-texts", "texts: [{ label: One, text: a }, { label: Two, text: b, tokens: 2 }]", '6 Unknown field "tokens".', "correct its name"],
  ["history-cost", "calls: 21\ntokensPerCall: 1000", '6 "calls" is too big.', "maximum is 20"],
  ["history-cost", "calls: 0\ntokensPerCall: 1000", '6 "calls" is too small.', "minimum is 1"],
  ["history-cost", "calls: 5\ntokensPerCall: 5100", '7 "tokensPerCall" is too big.', "maximum is 5000"],
  ["history-cost", "calls: 5\ntokensPerCall: 1050", '7 "tokensPerCall" must be a multiple of 100.', "Correct"],
  ["history-cost", "calls: 5", '5 "tokensPerCall" is missing.', 'Add "tokensPerCall:"'],
  ["history-cost", "calls: 5\ntokensPerCall: 300\nshortTokensPerCall: 300", "8 Short tool results do not make a call smaller here.", 'below "tokensPerCall"'],
])("a wrong prop of %s names its fix (%#)", (type, props, message, fix) => {
  const { problems } = parse(`## Step\n\n${sceneOf(type, props)}`);
  expect(problems.map(({ line, message }) => `${line - headerLines} ${message}`)).toEqual([message]);
  expect(problems[0]?.fix).toContain(fix);
});

test("broken YAML points at its own line", () => {
  expect(report(`## Step\n\n${fence("board", "id: a\nid: b")}`)).toEqual([
    '5 error The field "id" is there twice.',
  ]);
});

test.each([
  ["single", "[a]", "must be text"],
  ["multiple", "a", "must be a list"],
  ["multiple", "[a, a]", "is there twice"],
  ["multiple", "[a, c]", "is not one of the options"],
  ["essay", "a", "unknown value"],
])("a %s question with answer %s is refused: %s", (kind, answer, message) => {
  const yaml = `id: q\nkind: ${kind}\nprompt: P\noptions: [a, b]\nanswer: ${answer}\nexplanation: E\nnodes: []`;
  expect(report(`## Step\n\n${fence("question", yaml)}`)).toEqual([expect.stringContaining(message)]);
});

test("a source line must name a source from the header", () => {
  expect(report("## Step\n\nText.\n\n### Source\n\n- handbook, p. 1\n- novel, p. 2\n\nLoose text.")).toEqual([
    '8 error Unknown source "novel".',
    "10 error This is not a source line.",
  ]);
});

test("a source keeps the markup of its detail", () => {
  const step = lessonOf("## Step\n\nText.\n\n### Source\n\n- handbook, README and `a_b` (*new*)\n- handbook").steps[0];
  expect(step?.sources.map(({ detail }) => detail)).toEqual([
    'README and <code dir="auto" data-short="">a_b</code> (<em>new</em>)',
    "",
  ]);
});

test.each([
  ["Intro.\n\n## Step\n\nText.", ["1 error There is text before the first step."]],
  ["", ["-11 error The lesson has no steps."]],
  ["## Step", ['1 error The step "Step" is empty.']],
  ["# Title\n\n## Step\n\nText.", ["1 error A # heading has no place in a lesson."]],
  ["## Step\n\nText.\n\n### Sources\n\n- handbook", ['5 error "Sources" looks like a reserved heading.']],
  ["## Step\n\nText.\n\n### Under the hood", ['5 error "Under the hood" is empty in "Step".']],
  [
    `## Step\n\n${fence("board", "id: a")}\n${fence("board", "id: b")}`,
    ['7 error "Step" has more than one board or scene.'],
  ],
  [`## Step\n\nText.\n\n- item\n\n  ${fence("board", "id: a").replaceAll("\n", "\n  ")}`, [
    "7 error A los: block cannot be inside a list or a quote.",
  ]],
  [`## Step\n\nText.\n\n### Under the hood\n\nMore.\n\n${fence("board", "id: a")}`, [
    '9 error A los: block cannot be under "Under the hood".',
  ]],
  ["## Step\n\n```python\nx = 1\n\n## Lost step", ["3 error This block is never closed."]],
])("structure: %j", (body, expected) => {
  expect(report(body)).toEqual(expected);
});

test("core text over 90 words is a warning; blocks and Under the hood do not count", () => {
  const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");
  const step = (count: number) =>
    `## Step\n\n${words(count)}\n\n${fence("scene", `type: tokenizer\nprops: { text: "${words(50)}" }`)}\n### Under the hood\n\n${words(401)}`;
  expect(lessonOf(step(90)).steps[0]?.underTheHood?.readingMinutes).toBe(3);
  const { value, problems } = parse(step(91));
  expect(value).toBeDefined();
  expect(problems).toMatchObject([{ severity: "warning", line: headerLines + 1 }]);
});

test("exercise and question ids are unique in a lesson", () => {
  const question = (id: string) =>
    fence("question", `id: ${id}\nkind: short\nprompt: P\nanswer: A\nexplanation: E\nnodes: []`);
  expect(report(`## Step\n\n${question("q")}\n${question("q")}`)).toEqual([
    '13 error The question id "q" is there twice.',
  ]);
});

test("step titles are unique in a lesson, because the learner's place is saved by title", () => {
  const { value, problems } = parse("## One\n\nText.\n\n## Two\n\nText.\n\n## One\n\nText.");
  expect(value).toBeUndefined();
  expect(problems).toMatchObject([
    { line: headerLines + 9, message: 'The step title "One" is there twice.', fix: "Give every step its own title." },
  ]);
});

test("a file without a header still reports its other problems", () => {
  expect(parseLesson("## Step\n\nText.\n\n# Oops", file).problems.map(({ line }) => line)).toEqual([1, 5]);
});

test("a block that is never closed is named where it starts, whatever it swallows", () => {
  const scene = fence("scene", "type: tokenizer\nprops: { text: a }");
  expect(report(`## Step\n\n\`\`\`python\nx = 1\n\n## Lost step\n\n${scene}\nMore.`)).toEqual([
    "3 error This block is not closed: line 20 opens another one inside it.",
  ]);
  expect(report(`## Step\n\n\`\`\`los:board\nid: a\n\n## Lost step\n\n${scene}`)).toHaveLength(1);
  expect(report("## Step\n\n````python\nx\n```\n")).toEqual(["3 error This block is never closed."]);
  expect(report("## Step\n\n```python\nx\n    ```")).toEqual(["3 error This block is never closed."]);
  expect(report("## Step\n\n> ```\n> x\n\nText.")).toEqual(["3 error This block is never closed."]);
});

test.each([
  "````markdown\n```python\nx\n```\n````",
  "~~~\n```python\n~~~",
  "```python\n## a comment\n```",
  "```\n```",
  "```\n\n```",
  "> ```\n> x\n> ```",
  "- ```\n  x\n  ```",
])("a closed block is fine: %j", (markdown) => {
  expect(report(`## Step\n\nText.\n\n${markdown}`)).toEqual([]);
});

test.each([
  ["True", '"True"'],
  ["1.10", '"1.10"'],
  ["007", '"007"'],
  ["0x1F", '"0x1F"'],
  ["null", '"null"'],
])("the advice to quote %s keeps the author's text", (written, quoted) => {
  const yaml = `id: q\nkind: short\nprompt: P\nanswer: ${written}\nexplanation: E\nnodes: []`;
  expect(parse(`## Step\n\n${fence("question", yaml)}`).problems).toMatchObject([
    { line: headerLines + 7, fix: `Put quotes around it: ${quoted}.` },
  ]);
});

test.each([
  ["a table row", "First.\n\n| a | b |\n|---|---|\n| x | y |\n| x | [n](../note.md) |", 8],
  ["a table's first row", "First.\n\n| a | [n](../note.md) |\n|---|---|\n| x | y |", 5],
  ["a Persian address", "one\ntwo\nsee [n](notes/صف.md)", 5],
  ["the second of two equal links", "[n](https://example.com/../note.md)\n\n`../note.md`\nsee [n](../note.md)", 6],
  ["HTML after a code span", "`<b>`\ntwo\n**x** <b>", 5],
])("a problem in %s has the right line", (_, markdown, line) => {
  expect(parse(`## Step\n\n${markdown}`).problems.map((problem) => problem.line - headerLines)).toEqual([line]);
});

test("a refused address is quoted as the author wrote it", () => {
  expect(parse("## Step\n\n[n](notes/صف.md)").problems[0]?.message).toContain('"notes/صف.md"');
});

test.each([
  ["##Second step", "looks like a heading"],
  ["Text\n###Source", "looks like a heading"],
  ["```Los:board\nid: a\n```", 'block "Los:board" is shown as plain code'],
  ["```yaml los:board\nid: a\n```", "is shown as plain code"],
  ["```los-board\nid: a\n```", 'Unknown block "los-board"'],
  ["```lso:scene\nid: a\n```", "is shown as plain code"],
  ["```exercise\nid: a\n```", "is shown as plain code"],
  ["![[pic.png]]", 'The Obsidian embed "![[pic.png]]"'],
  ["see [[Other note|x]]", 'The Obsidian link "[[Other note|x]]"'],
  ["![a](x)", "Images are not supported"],
  ["a %%secret%% b", "Obsidian comments"],
])("%j is pointed out", (markdown, message) => {
  expect(report(`## Step\n\nText.\n\n${markdown}`)).toEqual([expect.stringContaining(message)]);
});

test("an embed and a link in one line are both pointed out", () => {
  expect(report("## Step\n\nText.\n\n![[pic.png]] and [[Other]]")).toHaveLength(2);
});

test("the same characters in code are left alone", () => {
  expect(report("## Step\n\n`[[x]]` and `%%y%%`\n\n```\n##x\n[[x]] %%y%%\n```\n\n#tag")).toEqual([]);
});

test("a step without core text and an empty source line are warnings", () => {
  expect(report("## Step\n\n### Source\n\n- handbook\n-\n- handbook, p. 2")).toEqual([
    '1 warning The step "Step" has no core text.',
    "6 warning This source line is empty.",
  ]);
});

test("Obsidian's tags and aliases may be in the header, and stay out of the lesson", () => {
  const text = `${header.replace("id: sample", "id: sample\ntags: [x]\naliases:\n  - y")}## Step\n\nText.`;
  const { value, problems } = parseLesson(text, file);
  expect(problems).toEqual([]);
  expect(lessonSchema.parse(value)).toEqual(value);
});

test("a file stops after 100 errors and says there are more", () => {
  const links = (count: number) => Array.from({ length: count }, (_, index) => `[a](javascript:${index})`).join("\n\n");
  expect(parse(`## Step\n\n${links(100)}`).problems.filter(({ severity }) => severity === "error")).toHaveLength(100);
  const { value, problems } = parse(`## Step\n\n${links(500)}`);
  expect(value).toBeUndefined();
  expect(problems).toHaveLength(101);
  expect(problems.at(-1)).toMatchObject({ severity: "error", message: "This file has more errors; they are not shown." });
});

test("any number of warnings leaves the lesson readable", () => {
  const { value, problems } = parse(`## Step\n\n${"a <b> c\n\n".repeat(500)}`);
  expect(value).toBeDefined();
  expect(problems.length).toBeLessThan(110);
});

test("a problem never quotes a whole file", () => {
  const { problems } = parse(`## Step\n\n[a](javascript:${"x".repeat(50_000)})`);
  expect(problems[0]?.message.length).toBeLessThan(400);
});

test("key points are optional, and are 3 to 7 short sentences", () => {
  const withPoints = (points: string[]) => parseLesson(header.replace("sources:", `keyPoints: ${JSON.stringify(points)}\nsources:`) + "## Step\n\nText.", file);
  expect(lessonOf("## Step\n\nText.").keyPoints).toBeUndefined();
  expect(withPoints(["One.", "Two.", "x".repeat(200)])).toMatchObject({ problems: [], value: { keyPoints: ["One.", "Two.", "x".repeat(200)] } });
  for (const points of [[], ["One.", "Two."], Array.from({ length: 8 }, () => "Point."), ["One.", "Two.", "x".repeat(201)], ["One.", "Two.", " "]]) {
    const [problem] = withPoints(points).problems;
    expect(problem).toMatchObject({ severity: "error", file });
    expect(problem?.message).toContain("keyPoints");
  }
});

test("an exercise may name the call to step through, if the solution defines what it calls", () => {
  const lesson = (call: string) => `${header}\n## Step\n\n${fence("exercise", `id: e\ntitle: T\nprompt: P\nstarter: ''\ntests:\n  - { name: n, code: c }\nsolution: "def f(n): return n"\ntrace: ${call}`)}`;
  expect(parseLesson(lesson("f(2)"), file).problems).toEqual([]);
  expect(parseLesson(lesson("g(2)"), file).problems).toMatchObject([{ severity: "error", message: '"trace" calls nothing that the solution defines.' }]);
});

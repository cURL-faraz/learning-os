import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseRoadmap } from "@/content";
import { describeTree, parseTree, roadmapYaml, TREE_LIMITS, TreeError, type OutlineLayer, type OutlineNode, type Tree } from "./index";

const fixture = (file: string) => parseTree(readFileSync(`fixtures/trees/${file}`), { name: file });

type Shape = string | [string, ...Shape[]];
const shapeOf = ({ title, nodes }: OutlineLayer | OutlineNode): Shape => (nodes.length ? [title, ...nodes.map(shapeOf)] : title);
const shape = (input: string) => parseTree(input).outline.layers.map(shapeOf);
const entriesOf = ({ outline }: Tree) => {
  const visit = (entry: OutlineLayer | OutlineNode): (OutlineLayer | OutlineNode)[] => [entry, ...entry.nodes.flatMap(visit)];
  return outline.layers.flatMap(visit);
};
const idsOf = (input: string) => entriesOf(parseTree(input)).map(({ id }) => id);
const skippedIn = (tree: Tree) => tree.lines.flatMap((line) => (line.as === "skipped" ? [`${line.line} ${line.reason}`] : []));
const roadmapOf = (tree: Tree) => parseRoadmap(roadmapYaml(tree.outline), `Roadmaps/${tree.outline.id}.yaml`);

describe("the three styles", () => {
  test("a drawn tree keeps order, nesting, numbers, labels, completion and lines", () => {
    const { outline } = fixture("drawn.txt");
    expect(outline).toMatchObject({ id: "practical-gardening", title: "Practical Gardening" });
    expect(outline.layers.map(shapeOf)).toEqual([
      "Welcome",
      ["Soil and Water", "Before You Start", ["What Is Soil?", "Clay", "Sand"], "Watering by Hand", "Quiz"],
      ["Seeds", "Before You Start", "Sowing & Thinning", "Quiz"],
      ["Tools", "Sharpening a Spade"],
    ]);
    expect(outline.layers[1]).toMatchObject({ line: 5, text: "2. Soil and Water (40%)", number: "2", completion: 40, labels: [] });
    expect(outline.layers[1]?.nodes[1]?.nodes[0]).toEqual({
      id: "clay",
      line: 8,
      text: "Clay [Lesson]",
      title: "Clay",
      number: null,
      labels: ["Lesson"],
      completion: null,
      checked: null,
      nodes: [],
    });
  });

  test("indented text with tabs, spaces and numbers", () => {
    const tree = fixture("indented.txt");
    expect(tree.outline.title).toBe("Practical Gardening");
    expect(tree.outline.layers.map(shapeOf)).toEqual([
      ["Soil and Water", ["What is soil?", "Clay", "Sand"], "Watering by hand"],
      ["Seeds", "Sowing", "Thinning"],
    ]);
    expect(entriesOf(tree).map(({ number }) => number)).toEqual(["1", "1.1", "1.1.1", "1.1.2", "1.2", "2", "2.1", "2.2"]);
  });

  test("Markdown headings, lists and checkboxes, with the prose listed as skipped", () => {
    const tree = fixture("list.md");
    expect(tree.outline.title).toBe("Practical Gardening");
    expect(tree.outline.layers.map(shapeOf)).toEqual([
      ["Soil and water", ["What is soil?", "Clay", "Sand"], "Watering by hand"],
      ["Seeds", "Sowing", "Thinning"],
    ]);
    expect(tree.outline.layers[0]?.nodes).toMatchObject([{ checked: true }, { checked: false, completion: 40 }]);
    expect(skippedIn(tree).filter((line) => !line.endsWith("blank"))).toEqual([
      "1 front matter",
      "2 front matter",
      "3 front matter",
      "15 neither a heading nor a list entry",
    ]);
    expect(tree.lines[5]).toMatchObject({ as: "header" });
  });

  test("Persian text, digits, percentages and labels", () => {
    const tree = fixture("persian.txt");
    expect(tree.outline).toMatchObject({ title: "باغبانی عملی", id: "baghbany-amly" });
    expect(entriesOf(tree)).toMatchObject([
      { title: "خاک و آب", id: "khak-v-ab", number: "۱", completion: 40 },
      { title: "خاک چیست؟", id: "khak-chyst", labels: ["درس"] },
      { title: "آب‌دادن با دست", id: "ab-dadn-ba-dst" },
      { title: "آزمون", id: "azmvn", labels: ["تمرین"] },
      { title: "بذر", id: "bzr", completion: 0 },
      { title: "🌱 کاشت", id: "kasht" },
    ]);
    expect(tree.counts).toMatchObject([{ type: "درس", stated: 3, found: 3 }, { type: "تمرین", stated: 1, found: 1 }]);
  });
});

describe("drawing characters and whitespace", () => {
  const expected = [["A", ["B", "C"], "D"], "E"];
  test.each([
    ["box", "├── A\n│   ├── B\n│   │   └── C\n│   └── D\n└── E"],
    ["heavy and double", "┣━━ A\n┃   ╠══ B\n┃   ║   ╚══ C\n┃   ┗━━ D\n┗━━ E"],
    ["rounded, two wide", "├─ A\n│ ├─ B\n│ │ ╰─ C\n│ ╰─ D\n╰─ E"],
    ["npm", "├─┬ A\n│ ├─┬ B\n│ │ └── C\n│ └── D\n└── E"],
    ["ASCII", "|-- A\n|   |-- B\n|   |   `-- C\n|   `-- D\n`-- E"],
    ["ASCII plus", "+-- A\n|   +-- B\n|   |   \\-- C\n|   \\-- D\n\\-- E"],
    ["Windows", "+---A\n|   +---B\n|   |   \\---C\n|   \\---D\n\\---E"],
    ["non-breaking spaces", "├──\u00a0A\n│\u00a0\u00a0 ├── B\n│\u00a0\u00a0 │\u00a0\u00a0 └── C\n│\u00a0\u00a0 └──\u00a0D\n└── E"],
    ["tabs", "├── A\n│\t├── B\n│\t│\t└── C\n│\t└── D\n└── E"],
    ["bullets", "* A\n  + B\n    - C\n  • D\n* E"],
    ["tabs and spaces", "A\n\tB\n\t  C\n    D\nE"],
    ["old Mac line endings", "A\r  B\r    C\r  D\rE"],
    ["byte order mark and Windows line endings", "\uFEFFA\r\n  B\r\n    C\r\n  D\r\nE\r\n"],
    ["marks for writing direction", "\u200FA\n  \u200FB\n    \u200FC\n  D\nE"],
    ["headings", "# A\n## B ##\n### C\n## D\n# E"],
    ["numbers only", "1. A\n1.1 B\n1.1.1 C\n1.2 D\n2. E"],
    ["underlined headings", "A\n===\nB\n---\nC\n\nD\n---\n\nE\n==="],
  ])("%s", (_, input) => {
    expect(shape(input)).toEqual(expected);
  });

  test("a list right below its plain or numbered title belongs to it", () => {
    expect(shape("Basics\n- Queues\n- Stacks\nFurther\n- Rings")).toEqual([["Basics", "Queues", "Stacks"], ["Further", "Rings"]]);
    expect(shape("1. Basics\n├── Queues\n└── Stacks\n2. Further\n└── Rings")).toEqual([["Basics", "Queues", "Stacks"], ["Further", "Rings"]]);
  });

  test("a tree in a code fence, with text around it", () => {
    const tree = parseTree("Here it is:\n```\nGarden\n├── Soil\n│   └── Clay\n└── Seeds\n\n2 directories, 1 file\n```");
    expect(tree.outline).toMatchObject({ title: "Garden", layers: [{ title: "Soil" }, { title: "Seeds" }] });
    expect(skippedIn(tree)).toEqual(["2 code fence", "7 blank", "8 outside the drawn tree", "9 code fence"]);
    expect(describeTree(tree)).toContain("line 8: 2 directories, 1 file");
  });

  test("a file name that Windows lists without a branch is kept", () => {
    expect(shape("Garden\n│   notes\n│\n└───Soil\n        clay")).toEqual(["notes", ["Soil", "clay"]]);
  });
});

describe("the words of an entry", () => {
  const read = (text: string) => {
    const { title, number, labels, completion, checked } = entriesOf(parseTree(`- Before\n  - ${text}`))[1] ?? {};
    return { title, number, labels, completion, checked };
  };
  const none = { number: null, labels: [], completion: null, checked: null };

  test.each([
    ["Queues (54%)", { title: "Queues", completion: 54 }],
    ["Queues – 7.5 %", { title: "Queues", completion: 7.5 }],
    ["Queues: 10%", { title: "Queues", completion: 10 }],
    ["Queues [Video] (0%)", { title: "Queues", labels: ["Video"], completion: 0 }],
    ["Queues (0%) [Video] [Bonus]", { title: "Queues", labels: ["Video", "Bonus"], completion: 0 }],
    ["[Video] Queues", { title: "Queues", labels: ["Video"] }],
    ["[x] 1.2.3) Queues", { title: "Queues", number: "1.2.3", checked: true }],
    ["☐ Queues", { title: "Queues", checked: false }],
    ["Cut the cost by 50%", { title: "Cut the cost by 50%" }],
    ["Growth (250%)", { title: "Growth (250%)" }],
    ["3 ways to wait", { title: "3 ways to wait" }],
    ["Reading a[i]", { title: "Reading a[i]" }],
    ["[Queues](https://example.com)", { title: "[Queues](https://example.com)" }],
    ["Two  spaces\u00a0stay", { title: "Two  spaces\u00a0stay" }],
    ["[Lesson]", { title: "[Lesson]" }],
    ["(50%)", { title: "(50%)" }],
  ])("%s", (text, expected) => {
    expect(read(text)).toEqual({ ...none, ...expected });
  });
});

describe("header and title", () => {
  test("counts are compared with labels, layers and entries, and a difference is explained", () => {
    const tree = fixture("drawn.txt");
    expect(tree.counts).toEqual([
      { type: "Lessons", line: 1, stated: 7, found: 7, counted: "label" },
      { type: "Videos", line: 1, stated: 2, found: 1, counted: "label" },
      { type: "Exercises", line: 1, stated: 2, found: 2, counted: "label" },
      { type: "Chapters", line: 1, stated: 4, found: 4, counted: "layers" },
    ]);
    const report = describeTree(tree);
    expect(report).toContain("Videos: 2 stated, 1 found (1 missing)");
    expect(report).toContain("1 layer without any nodes");
    expect(report).toContain("19 lines: 1 header, 4 layer, 10 node, 4 skipped");
  });

  test("a type that no entry has is reported, and names or durations are not counts", () => {
    const { counts, outline } = parseTree("12 Factors (1,200 Quizzes, 3 hours)\n├── A [Quiz]\n└── B");
    expect(counts).toEqual([{ type: "Quizzes", line: 1, stated: 1200, found: 1, counted: "label" }]);
    expect(outline.title).toBe("12 Factors");
    expect(describeTree(parseTree("X (3 Videos)\n├── A"))).toContain("0 found (3 missing; nothing in the file has this label)");
  });

  test("counts on a line of their own", () => {
    const { outline, counts, lines } = parseTree("Garden\n2 Lessons, 1 Video\nSoil\n  Clay [Lesson]\nSeeds\n  Sowing [Lesson]");
    expect(outline).toMatchObject({ title: "Garden", layers: [{ title: "Soil" }, { title: "Seeds" }] });
    expect(counts).toMatchObject([{ stated: 2, found: 2 }, { stated: 1, found: 0 }]);
    expect(lines.slice(0, 3).map(({ as }) => as)).toEqual(["header", "header", "layer"]);
  });

  test("one level becomes one layer with the title, or the file name", () => {
    const { outline } = parseTree("- Queues\n- Stacks", { name: "my notes" });
    expect(outline).toMatchObject({ id: "my-notes", title: "my notes", layers: [{ id: "my-notes", title: "my notes", line: null }] });
    expect(outline.layers[0]?.nodes.map(({ title }) => title)).toEqual(["Queues", "Stacks"]);
    expect(parseTree("Garden\n\nSoil\nSeeds").outline).toMatchObject({ title: "Garden", layers: [{ nodes: [{ title: "Soil" }, { title: "Seeds" }] }] });
    expect(parseTree(".\n├── a\n└── b", { name: "notes" }).outline.title).toBe("notes");
  });

  test("a title apart from a single layer does not take the layer's place", () => {
    expect(parseTree("Garden\n\nSoil\n  Clay\n  Sand").outline).toMatchObject({ title: "Garden", layers: [{ title: "Soil", line: 3 }] });
  });
});

describe("ids", () => {
  test("a repeated title gets its parent in front, wherever it stands", () => {
    const soil = "Soil\n  Quiz\n  Clay\n";
    const seeds = "Seeds\n  Quiz\n";
    expect(idsOf(soil + seeds)).toEqual(["soil", "soil-quiz", "clay", "seeds", "seeds-quiz"]);
    expect(idsOf(seeds + soil)).toEqual(["seeds", "seeds-quiz", "soil", "soil-quiz", "clay"]);
  });

  test("the same parent and title elsewhere, and the same title twice in one place", () => {
    const [, , first, , , second] = idsOf("A\n  Week\n    Quiz\nB\n  Week\n    Quiz");
    expect(first).toMatch(/^week-quiz-[a-z0-9]{7}$/);
    expect(second).toMatch(/^week-quiz-[a-z0-9]{7}$/);
    expect(second).not.toBe(first);
    expect(idsOf("A\n  Quiz\n  Quiz\n  A quiz 2")).toEqual(["a", "a-quiz", "a-quiz-3", "a-quiz-2"]);
  });

  test("titles that differ only in symbols, scripts without Latin spelling, emoji and long titles", () => {
    expect(idsOf("X\n  C\n  C++\n  C#\n  Café & Crème").slice(1)).toEqual(["c", "c-plus-plus", "c-sharp", "cafe-creme"]);
    const [, chinese, mixed, emoji, long, longer] = idsOf(`X\n  队列\n  队列 FIFO\n  🌱\n  ${"word ".repeat(400)}a\n  ${"word ".repeat(400)}b`);
    expect(chinese).toMatch(/^node-[a-z0-9]{7}$/);
    expect(mixed).toMatch(/^fifo-[a-z0-9]{7}$/);
    expect(emoji).toMatch(/^node-[a-z0-9]{7}$/);
    expect(long?.length).toBeLessThanOrEqual(60);
    expect(longer).not.toBe(long);
  });
});

describe("the roadmap file", () => {
  test.each(["drawn.txt", "indented.txt", "list.md", "persian.txt"])("%s gives a valid roadmap with every node", (file) => {
    const tree = fixture(file);
    const { value, problems } = roadmapOf(tree);
    expect(problems).toEqual([]);
    const nodeTitles = entriesOf(tree)
      .filter((entry) => !tree.outline.layers.some((layer) => layer === entry))
      .map(({ title }) => title);
    expect(value?.layers.flatMap(({ nodes }) => nodes.map(({ title }) => title))).toEqual(nodeTitles);
    expect(value?.layers.flatMap(({ nodes }) => nodes).every(({ depth }) => depth === "job-ready")).toBe(true);
  });

  test("comments keep what a roadmap has no field for", () => {
    expect(roadmapYaml(fixture("drawn.txt").outline)).toContain("# line 8, under What Is Soil?: Clay [Lesson]\n");
  });
});

describe("files that cannot be read", () => {
  const failure = (input: string | Uint8Array) => {
    try {
      parseTree(input);
    } catch (error) {
      if (error instanceof TreeError) return `${error.code}: ${error.message}`;
      throw error;
    }
    return undefined;
  };
  test.each([
    ["empty", "", /^empty: No layers or nodes/],
    ["only spaces and drawing", " \n│\n├──\n", /^empty/],
    ["only counts", "10 Lessons", /^empty/],
    ["a picture", Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), /^not-text/],
    ["a zero byte", "Queues\nSta\0cks", /^not-text: Line 2/],
    ["too many bytes", "a".repeat(TREE_LIMITS.bytes + 1), /^too-large: .*1024 KB/],
    ["too many lines", "a\n".repeat(TREE_LIMITS.lines + 1), /^too-large: .*20000 lines/],
    ["too deep", Array.from({ length: 40 }, (_, index) => `${" ".repeat(index)}a`).join("\n"), /^too-deep: Line 31/],
  ])("%s", (_, input, message) => {
    expect(failure(input)).toMatch(message);
  });

  test("Notepad's UTF-16 is read", () => {
    expect(parseTree(Buffer.from("\uFEFFخاک\r\n  Clay", "utf16le")).outline.title).toBe("خاک");
  });

  test("the largest files stay quick", () => {
    const size = TREE_LIMITS.bytes;
    const lines = TREE_LIMITS.lines;
    const inputs = [
      "same\n".repeat(lines),
      "# T\n- a\n" + "prose\n".repeat(lines - 2),
      "1 Lesson\n".repeat(lines - 1) + "a",
      ...["[a] ", "(", "1.", "](", " ", "├", "- ", "50% ", "#", "= ", "\u200f", "[", "١٬", "|-"].flatMap((piece) => {
        const long = piece.repeat(Math.floor(size / piece.length / 2));
        return [`x${long}y`, `${long}x`, `x${long}`];
      }),
    ];
    for (const input of inputs) {
      const start = performance.now();
      describeTree(parseTree(input));
      expect(performance.now() - start, JSON.stringify(input.slice(0, 20))).toBeLessThan(3000);
    }
  });
});

describe("any file", () => {
  /** Mulberry32: the same numbers on every run. */
  const numbers = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const words = ["Quiz", "Soil", "خاک", "آب‌دادن", "队列", "🌱", "C++", "a: b", '"q"', "# x", "l'eau", "\u2028", "&a", "*b", "{c}", "%d", "\ud7ff", "Q\u00a0R"];

  test("no line is lost, order is kept, ids are unique and the roadmap is valid", () => {
    const pieces = [...words, "├── ", "│   ", "└─", "|-- ", "- ", "* ", "#", "## ", "\t", "  ", " ", "1. ", "1.2 ", "[Lesson]", "(50%)", "[ ] ", "---", "```", "===", "", "5 Lessons"];
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = numbers(seed);
      const pick = () => pieces[Math.floor(next() * pieces.length)] ?? "";
      const texts = Array.from({ length: 1 + Math.floor(next() * 25) }, () => Array.from({ length: Math.floor(next() * 5) }, pick).join(""));
      const input = [...texts, "- end"].join("\n");
      const tree = parseTree(input);
      const entries = entriesOf(tree);
      const lines = entries.flatMap(({ line }) => line ?? []);

      expect(tree.lines.map(({ text }) => text).join("\n"), input).toBe(input);
      expect(lines, input).toEqual(tree.lines.filter(({ as }) => as === "layer" || as === "node").map(({ line }) => line));
      for (const { line, text } of entries) if (line !== null) expect(tree.lines[line - 1]?.text, input).toContain(text);
      for (const line of tree.lines) {
        if (line.as === "skipped" && (line.reason === "blank" || line.reason === "only drawing")) expect(line.text, input).not.toMatch(/[\p{L}\p{N}]/u);
      }
      const { value, problems } = roadmapOf(tree);
      expect(problems, input).toEqual([]);
      const { layers } = tree.outline;
      expect(value?.layers.map(({ id }) => id), input).toEqual(layers.map(({ id }) => id));
      expect(value?.layers.flatMap(({ nodes }) => nodes.length).reduce((a, b) => a + b), input).toBe(entries.length - layers.length);
      expect(entriesOf(parseTree(input)), input).toEqual(entries);
    }
  });

  test("every style of one outline reads back the same", () => {
    interface Topic { title: string; children: Topic[] }
    for (let seed = 1; seed <= 100; seed += 1) {
      const next = numbers(seed);
      let count = 0;
      const grow = (level: number): Topic[] =>
        Array.from({ length: 1 + Math.floor(next() * 3) }, () => {
          count += 1;
          return { title: `Topic ${count} خاک`, children: level < 5 && (level === 0 || next() < 0.5) ? grow(level + 1) : [] };
        });
      const topics = [...grow(0), ...grow(0)];
      const indented = (list: Topic[], unit: string, mark: string, level = 0): string[] =>
        list.flatMap(({ title, children }) => [`${unit.repeat(level)}${mark}${title}`, ...indented(children, unit, mark, level + 1)]);
      const drawn = (list: Topic[], [tee, end, bar, gap]: [string, string, string, string], before = ""): string[] =>
        list.flatMap(({ title, children }, index) => {
          const isLast = index === list.length - 1;
          return [`${before}${isLast ? end : tee}${title}`, ...drawn(children, [tee, end, bar, gap], before + (isLast ? gap : bar))];
        });
      const expected = topics.map(function toShape({ title, children }): Shape {
        return children.length ? [title, ...children.map(toShape)] : title;
      });
      for (const style of [
        indented(topics, "  ", ""),
        indented(topics, "\t", ""),
        indented(topics, "   ", "- "),
        drawn(topics, ["├── ", "└── ", "│   ", "    "]),
        drawn(topics, ["|-- ", "`-- ", "|   ", "    "]),
      ]) expect(shape(style.join("\n")), style.join("\n")).toEqual(expected);
    }
  });
});

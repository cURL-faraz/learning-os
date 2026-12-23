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

describe("section names without a mark of their own", () => {
  const sections = [["Module 1: Soil", "Clay", "Sand"], ["Module 2: Water", "Rain"]];
  test.each([
    ["plain", "# Garden\n\nModule 1: Soil\n- Clay\n- Sand\n\nModule 2: Water\n- Rain"],
    ["bold", "# Garden\n\n**Module 1: Soil**\n- Clay\n- Sand\n\n**Module 2: Water**\n- Rain"],
    ["a blank line before each list", "# Garden\n\nModule 1: Soil\n\n- Clay\n- Sand\n\nModule 2: Water\n\n- Rain"],
    ["numbered lists", "# Garden\n\nModule 1: Soil\n1. Clay\n2. Sand\n\n**Module 2: Water**\n1. Rain"],
    ["after an introduction", "# Garden\n\nThe order matters.\n\nModule 1: Soil\n- Clay\n- Sand\n\nModule 2: Water\n- Rain"],
  ])("%s", (_, input) => {
    expect(parseTree(input).outline.title).toBe("Garden");
    expect(shape(input)).toEqual(sections);
  });

  test.each([
    ["with a colon", "# Garden\n\n**Week 1 - Soil basics:**\n- Clay\n\n**Week 2 - Water basics:**\n- Rain", [["Week 1 - Soil basics:", "Clay"], ["Week 2 - Water basics:", "Rain"]]],
    ["with a description", "# Garden\n\n**Week 1: Soil**\nLearn what soil is made of.\n- Clay\n\n**Week 2: Water**\nLearn when to water.\n- Rain", [["Week 1: Soil", "Clay"], ["Week 2: Water", "Rain"]]],
    ["far above its list", "# Garden\n\n**Week 1: Soil**\n\n\n- Clay\n\n**Week 2: Water**\n\n\n- Rain", [["Week 1: Soil", "Clay"], ["Week 2: Water", "Rain"]]],
    ["without a list", "# Garden\n\n**Week 1: Soil**\n- Clay\n\n**Week 2: Exam**", [["Week 1: Soil", "Clay"], "Week 2: Exam"]],
    ["but not a sentence", "# Garden\n## Soil\n- Clay\n\n**Water it daily.**\n- Sand", [["Soil", "Clay", "Sand"]]],
  ])("a line that is bold as a whole is a name: %s", (_, input, sections) => {
    expect(shape(input)).toEqual(sections);
  });

  test("a bold line holds its list, and its number is read inside the marks", () => {
    const tree = parseTree("# Garden\n## **Phase 1**\n\n**1. Soil basics** (40%)\n- **Clay** holds water\n\n**2. Water**\n- Rain\n## Phase 2\n1. **Seeds**");
    expect(tree.outline.layers.map(shapeOf)).toEqual([
      ["Phase 1", ["Soil basics", "**Clay** holds water"], ["Water", "Rain"]],
      ["Phase 2", "Seeds"],
    ]);
    expect(tree.outline.layers[0]?.nodes[0]).toMatchObject({ number: "1", completion: 40, text: "**1. Soil basics** (40%)" });
  });

  test("a sentence, an introduction to a list and text inside a list are shown as skipped", () => {
    const tree = parseTree("# Garden\n## Soil\nIn this part you learn:\n- Clay\n  and why it holds water\n  - Red clay\n\nDo this one last.\n- Sand");
    expect(tree.outline.layers.map(shapeOf)).toEqual([["Soil", ["Clay", "Red clay"], "Sand"]]);
    const report = describeTree(tree);
    for (const line of ["line 3: In this part you learn:", "line 5: and why it holds water", "line 8: Do this one last."]) expect(report).toContain(line);
    expect(shape("# Garden\nBasics:\n- Queues\nFurther:\n- Rings")).toEqual([["Basics:", "Queues"], ["Further:", "Rings"]]);
  });

  test("a plain line stands above numbers that start again below it", () => {
    const input = "Garden\n\nPhase 1: Foundations\n1. Soil basics\n• Clay\n2. Water\n\nPhase 2: Growing (40%)\n1. Seeds\n• Sowing\n\nPhase 3: Exam";
    expect(parseTree(input).outline.title).toBe("Garden");
    expect(shape(input)).toEqual([["Phase 1: Foundations", ["Soil basics", "Clay"], "Water"], ["Phase 2: Growing", ["Seeds", "Sowing"]], "Phase 3: Exam"]);
    expect(shape("1. Soil\n2. Water\n2024 in gardening\n10. Tools")).toEqual([["Roadmap", "Soil", "Water", "2024 in gardening", "Tools"]]);
  });

  test("Persian sections with Persian numbers, plain or bold", () => {
    const sections = [["فصل اول: خاک", "خاک رس", "شن"], ["فصل دوم: آب", "آبیاری دستی"]];
    const plain = "نقشه راه باغبانی\n\nفصل اول: خاک\n۱- خاک رس\n۲- شن\nفصل دوم: آب (۴۰٪)\n۱- آبیاری دستی";
    const tree = parseTree(plain);
    expect(tree.outline.title).toBe("نقشه راه باغبانی");
    expect(tree.outline.layers.map(shapeOf)).toEqual(sections);
    expect(tree.outline.layers[1]?.completion).toBe(40);
    expect(shape("# باغبانی\n\n**فصل اول: خاک**\n- خاک رس\n- شن\n\n**فصل دوم: آب**\n- آبیاری دستی")).toEqual(sections);
  });

  test("lines between two rules are only front matter without a blank line", () => {
    expect(shape("---\nBasics:\n- Queues\n- Stacks\n\n---\nFurther:\n- Rings")).toEqual([["Basics:", "Queues", "Stacks"], ["Further:", "Rings"]]);
  });
});

describe("marks for writing direction", () => {
  const plain = "- ۱. خاک (۵۰٪)\n  - رس [درس]\n    - رس سرخ\n- ۲. آب (۰٪)";
  const drawn = "باغبانی\n├── ۱. خاک (۵۰٪)\n│   ├── رس [درس]\n│   └── شن\n└── ۲. آب";
  const strip = (entry: OutlineLayer | OutlineNode): unknown => [entry.title, entry.number, entry.completion, entry.labels, entry.id, entry.nodes.map(strip)];
  test.each([
    ["embedding", "\u202B", "\u202C"],
    ["override", "\u202E", "\u202C"],
    ["isolate", "\u2067", "\u2069"],
    ["first strong isolate", "\u2068", "\u2069"],
    ["right-to-left mark", "\u200F", "\u200F"],
    ["Arabic letter mark", "\u061C", "\u061C"],
  ])("%s around lines, words and numbers changes nothing", (_, open, close) => {
    for (const text of [plain, drawn]) {
      const expected = parseTree(text).outline.layers.map(strip);
      for (const wrapped of [
        text.replace(/^.+$/gm, `${open}$&${close}`),
        text.replace(/[^\s│├└─]+/g, `${open}$&${close}`),
        text.replace(/[۰-۹]+/g, `${open}$&${close}`),
      ]) {
        const tree = parseTree(wrapped);
        expect(tree.outline.layers.map(strip), wrapped).toEqual(expected);
        expect(tree.lines.map((line) => line.text).join("\n")).toBe(wrapped);
      }
    }
  });

  test("the joiner inside Persian words stays", () => {
    expect(shape("- آب‌دادن\n  - رس")).toEqual([["آب‌دادن", "رس"]]);
  });
});

describe("wrapped titles in a drawn tree", () => {
  test("a line at the text column belongs to the entry above, and the report says so", () => {
    const tree = parseTree(
      "Garden\n├── 1. Everything you need to know about soil before\n│      you start\n│      digging (40%)\n│   ├── Clay soils and how they hold on to\n│   │   water [Lesson]\n│   └── Sand\n└── Water",
    );
    expect(tree.outline.layers.map(shapeOf)).toEqual([
      ["Everything you need to know about soil before you start digging", "Clay soils and how they hold on to water", "Sand"],
      "Water",
    ]);
    expect(tree.outline.layers[0]).toMatchObject({ line: 2, number: "1", completion: 40, nodes: [{ line: 5, labels: ["Lesson"] }, {}] });
    expect(tree.lines[2]).toMatchObject({ as: "joined", to: 2 });
    expect(tree.warnings).toEqual([]);
    const report = describeTree(tree);
    expect(report).toContain("3 joined");
    expect(report).toContain("line 4, to line 2: digging (40%)");
  });

  test.each([
    ["a note below a short title", "Garden\n├── Soil\n│   Remember the clay test\n└── Water", 3],
    ["a title that has ended", "Garden\n├── Everything about soil [Lesson]\n│   and clay\n└── Water", 3],
    ["another column", "Garden\n├── Everything about garden soil\n│     and clay\n└── Water", 3],
    ["a gap", "Garden\n├── Everything about garden soil\n│\n│   and clay\n└── Water", 4],
    ["a number", "Garden\n├── Everything about garden soil\n│   2. Clay\n└── Water", 3],
  ])("%s: the line is kept, with a warning", (_, input, line) => {
    const tree = parseTree(input);
    expect(tree.lines[line - 1]).toMatchObject({ as: "node" });
    expect(tree.warnings).toMatchObject([{ line }]);
    expect(describeTree(tree)).toContain(`line ${line}: ${tree.lines[line - 1]?.text.replace("│", "").trim()}`);
  });

  test("files that Windows lists four columns further in need no warning", () => {
    const tree = parseTree("Garden\n│   notes\n│\n├───Soil\n│   │   clay\n│   │   sand\n│   │\n│   └───Deep\n│           rock\n└───Water\n        rain");
    expect(tree.outline.layers.map(shapeOf)).toEqual(["notes", ["Soil", "clay", "sand", ["Deep", "rock"]], ["Water", "rain"]]);
    expect(tree.warnings).toEqual([]);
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
    ["**Queues**", { title: "Queues" }],
    ["[x] 2. **Queues (50%)**", { title: "Queues", number: "2", completion: 50, checked: true }],
    ["**Queues** and **stacks**", { title: "**Queues** and **stacks**" }],
    ["__init__", { title: "__init__" }],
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

describe("the title and the lines around it", () => {
  test("every header line is printed", () => {
    const report = describeTree(parseTree("Own a spade first.\n\n# Garden (40%)\n\nMade for beginners.\n\n## Soil\n- Clay"));
    expect(report).toContain("  header: 3\n    line 1: Own a spade first.\n    line 3: # Garden (40%)\n    line 5: Made for beginners.");
  });

  test("the first loose line above a drawn tree is the title, and a section stays a layer", () => {
    const many = parseTree("Garden\nPrerequisites\nOwn a spade\nTools\n├── Spade\n│   └── Handle\n└── Rake");
    expect(many.outline).toMatchObject({ title: "Garden", layers: [{ title: "Tools", line: 4 }] });
    expect(describeTree(many)).toContain("line 2: Prerequisites\n    line 3: Own a spade");

    const sections = "Soil\n├── Clay\n│   └── Red clay\n└── Sand\n";
    expect(parseTree(`Welcome\n\n${sections}`).outline).toMatchObject({ title: "Welcome", layers: [{ title: "Soil" }] });
    expect(parseTree(`Welcome\n\n${sections}\nWater\n└── Rain`).outline).toMatchObject({ title: "Welcome", layers: [{ title: "Soil" }, { title: "Water" }] });
    expect(parseTree(sections).outline).toMatchObject({ title: "Soil", layers: [{ title: "Clay" }, { title: "Sand" }] });
  });

  test("a line that introduces the tree or only counts is not its title", () => {
    const tree = "Garden\n├── Soil\n│   └── Clay\n└── Water";
    for (const before of ["Here it is:\n\n", "My notes\n```\n", "3 Lessons\n"]) {
      expect(parseTree(before + tree).outline, before).toMatchObject({ title: "Garden", layers: [{ title: "Soil" }, { title: "Water" }] });
    }
    expect(parseTree("Garden\n3 Lessons\n├── Soil\n│   └── Clay\n└── Water").outline).toMatchObject({ title: "Garden", layers: [{ title: "Soil" }, { title: "Water" }] });
    expect(parseTree("Here is a plan:\n\n## Soil\n- Clay\n## Water\n- Rain", { name: "notes" }).outline.title).toBe("notes");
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
    for (const title of ["Почва", "Χώμα", "אדמה"]) expect(idsOf(`X\n  ${title}`)[1]).toMatch(/^node-[a-z0-9]{7}$/);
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
    expect(roadmapYaml(parseTree("# Garden (40%)\n- Soil").outline)).toContain('# line 1: Garden (40%)\ntitle: "Garden"\n');
  });

  test("a long title above many nodes is shortened, and a file that grows too large is refused early", () => {
    const { outline } = parseTree(`T\n A\n  ${"w".repeat(50_000)}\n${"   x\n".repeat(19_000)}`);
    expect(roadmapYaml(outline).length).toBeLessThan(5_000_000);
    expect(() => roadmapYaml(outline, { maxKilobytes: 256 })).toThrow(expect.objectContaining({ code: "too-large", message: expect.stringContaining("256 KB") as string }) as Error);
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
    const pieces = [...words, "\u202B", "\u2069", "**", "Soil:", "Clay.", "\n", "├── Everything about garden soil\n│   ", "├── ", "│   ", "└─", "|-- ", "- ", "* ", "#", "## ", "\t", "  ", " ", "1. ", "1.2 ", "[Lesson]", "(50%)", "[ ] ", "---", "```", "===", "", "5 Lessons"];
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = numbers(seed);
      const pick = () => pieces[Math.floor(next() * pieces.length)] ?? "";
      const drafts = Array.from({ length: 1 + Math.floor(next() * 25) }, () => Array.from({ length: Math.floor(next() * 5) }, pick).join(""));
      const input = [...drafts, "- end"].join("\n");
      const tree = parseTree(input);
      const entries = entriesOf(tree);
      const lines = entries.flatMap(({ line }) => line ?? []);

      expect(tree.lines.map(({ text }) => text).join("\n"), input).toBe(input);
      expect(lines, input).toEqual(tree.lines.filter(({ as }) => as === "layer" || as === "node").map(({ line }) => line));
      // What a line says is in the outline, or the report shows that line.
      const wordsOf = (text: string) => text.replace(/[\u202B\u2069]/g, "").match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
      const said = new Map<number, string[]>();
      for (const { line, text } of entries) if (line !== null) said.set(line, wordsOf(text));
      const report = describeTree(tree).split("\n");
      for (const { line, text } of tree.lines) {
        const own = wordsOf(text);
        const isShown = report.some((shown) => /^ {4}line (\d+)[:,]/.exec(shown)?.[1] === String(line) && wordsOf(shown).slice(-own.length).join() === own.join());
        if (own.length && !isShown) expect(said.get(line)?.slice(0, own.length), `line ${line} of ${input}`).toEqual(own);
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

import type { z } from "zod";
import { countWords, plainText, readMarkdown, type Token } from "./markdown";
import { checkFileName, parseFile, type Draft, type ParsedFile } from "./parsed-file";
import type { FileProblems } from "./problems";
import {
  boardReferenceSchema,
  exerciseSchema,
  knownScenes,
  lessonFrontmatterSchema,
  questionSchema,
  sceneSchema,
  sourceSchema,
  type Lesson,
  type Part,
  type SceneTypes,
  type Source,
  type Step,
} from "./schemas";
import { readYaml, type YamlResult } from "./yaml";

const MAX_CORE_WORDS = 90;
const WORDS_PER_MINUTE = 200;

type Section = "core" | "underTheHood" | "source";

interface OpenStep {
  line: number;
  title: string;
  core: Part[];
  words: number;
  visuals: number;
  hasBlock: boolean;
  /** The reserved headings seen so far, with their lines. */
  headings: Map<Section, number>;
  underTheHood: Token[];
  sources: Step["sources"];
}

/** `file` is the path inside the vault: `Lessons/<lesson-id>/lesson.md`. */
export function parseLesson(text: string, file: string, scenes: SceneTypes = knownScenes): ParsedFile<Lesson> {
  return parseFile(file, (draft) => readLesson(text, scenes, draft));
}

function readLesson(text: string, scenes: SceneTypes, { problems, uses, defines }: Draft): Lesson | undefined {
  const defined = new Set<string>();
  const titles = new Set<string>();
  const { header, sources, body } = readHeader(text, problems);
  const markdown = readMarkdown(body, problems);

  const steps: Step[] = [];
  // The cast stops TypeScript assuming it stays undefined; the functions below change it.
  let step = undefined as OpenStep | undefined;
  let section = "core" as Section;
  let buffer: Token[] = [];
  let textBeforeSteps = false;

  const { tokens } = markdown;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!token) continue;
    const line = (token.map?.[0] ?? 0) + 1;
    if (token.type === "fence" && !checkFence(token, line)) {
      // What it swallowed is unknown, so nothing is said about it.
      if (step) step.hasBlock = true;
      else textBeforeSteps = true;
      continue;
    }

    if (token.type === "heading_open" && token.level === 0) {
      const title = plainText(tokens.slice(index + 1, index + 2)).trim();
      if (openHeading(token.tag, title, line)) {
        index += 2;
        continue;
      }
    }
    if (!step) {
      if (!textBeforeSteps) problems.error(line, "There is text before the first step.", 'Start with a "## Step title" line.');
      textBeforeSteps = true;
      continue;
    }
    if (token.type === "fence" && token.level === 0 && isTyped(token)) readBlock(step, token, line);
    else buffer.push(token);
  }
  closeStep();
  if (!steps.length && !textBeforeSteps) problems.error(1, "The lesson has no steps.", 'Add a "## Step title" line.');

  return header && { ...header, steps };

  /** Returns false for a heading that is ordinary text. */
  function openHeading(tag: string, title: string, line: number): boolean {
    const reserved = /^sources?:?$/i.test(title)
      ? "Source"
      : /^under[ -]the[ -]hood:?$/i.test(title)
        ? "Under the hood"
        : undefined;
    if (reserved && (tag !== "h3" || title !== reserved)) {
      problems.error(line, `"${title}" looks like a reserved heading.`, `Write it as "### ${reserved}".`);
    }
    if (reserved) {
      const next = reserved === "Source" ? "source" : "underTheHood";
      if (!step) return false;
      closeSection();
      section = next;
      if (step.headings.has(next)) {
        problems.error(line, `This step has "${reserved}" twice.`, "Join the two parts.");
      }
      step.headings.set(next, line);
      return true;
    }
    if (tag === "h1") {
      problems.error(line, "A # heading has no place in a lesson.", "Use ## to start a step; the title is in the header.");
      return true;
    }
    if (tag !== "h2") return false;
    closeStep();
    if (!title) problems.error(line, "This step has no title.", "Write a title after ##.");
    // The learner's place is saved by title.
    else if (titles.has(title)) {
      problems.error(line, `The step title "${title}" is there twice.`, "Give every step its own title.");
    }
    titles.add(title);
    step = {
      line,
      title,
      core: [],
      words: 0,
      visuals: 0,
      hasBlock: false,
      headings: new Map(),
      underTheHood: [],
      sources: [],
    };
    return true;
  }

  function flushText() {
    if (!step || !buffer.length) return;
    step.words += countWords(buffer.filter(({ type }) => type !== "fence" && type !== "code_block"));
    step.core.push({ kind: "text", html: markdown.render(buffer) });
    buffer = [];
  }

  function closeSection() {
    if (!step) return;
    if (section === "core") flushText();
    if (section === "underTheHood") step.underTheHood.push(...buffer);
    if (section === "source") readSources(step, buffer);
    buffer = [];
  }

  function closeStep() {
    closeSection();
    section = "core";
    if (!step) return;
    const { line, title, core, words, hasBlock, headings, underTheHood } = step;
    if (!core.length && !hasBlock && !headings.size) {
      problems.error(line, `The step "${title}" is empty.`, "Add its text or a block, or remove the heading.");
    }
    const hoodLine = headings.get("underTheHood");
    if (hoodLine && !underTheHood.length) {
      problems.error(hoodLine, `"Under the hood" is empty in "${title}".`, "Add its text or remove the heading.");
    }
    if (!core.length && !hasBlock && headings.size) {
      const fix = 'Add one short idea above "### Under the hood" and "### Source".';
      problems.warning(line, `The step "${title}" has no core text.`, fix);
    }
    if (words > MAX_CORE_WORDS) {
      const fix = 'Shorten it, split the step, or move detail to "### Under the hood".';
      problems.warning(line, `The core text of "${title}" has ${words} words; the aim is ${MAX_CORE_WORDS}.`, fix);
    }
    steps.push({
      title,
      core,
      underTheHood: underTheHood.length
        ? {
            html: markdown.render(underTheHood),
            readingMinutes: Math.max(1, Math.ceil(countWords(underTheHood) / WORDS_PER_MINUTE)),
          }
        : null,
      sources: step.sources,
    });
    step = undefined;
  }

  /** Returns false when it is unclear where the block ends. */
  function checkFence(token: Token, line: number): boolean {
    const { content, info, markup } = token;
    const [start, end] = token.map ?? [0, 0];
    const lineCount = content.split("\n").length - (content.endsWith("\n") || !content ? 1 : 0);
    // The parser ends an open block with the file or the list it is in. Only a closed one has a
    // line for each fence around its content.
    if (end - start !== lineCount + 2) {
      problems.error(line, "This block is never closed.", `Add a line with ${markup} after it.`);
      return false;
    }
    const mark = markup.charAt(0);
    const inner = new RegExp(`^ {0,3}${mark}{${markup.length},}[ \\t]*[^\\s${mark}]${mark === "`" ? "[^`\\n]*$" : ""}`, "m").exec(content);
    if (inner) {
      const innerLine = line + content.slice(0, inner.index).split("\n").length;
      const message = `This block is not closed: line ${innerLine} opens another one inside it.`;
      problems.error(line, message, `Add a line with ${markup} where it should end, or start it with more than ${markup}.`);
      return false;
    }
    if (isTyped(token) && token.level > 0) {
      problems.error(line, "A los: block cannot be inside a list or a quote.", "Move it to the start of the line.");
    }
    if (!isTyped(token) && /^los|\blos\b|(board|scene|exercise|question)s?\b/i.test(info)) {
      const fix = "Use los:board, los:scene, los:exercise or los:question, in small letters.";
      problems.warning(line, `The block "${info.trim()}" is shown as plain code.`, fix);
    }
    return true;
  }

  function readBlock(owner: OpenStep, token: Token, line: number) {
    if (section === "core") flushText();
    else {
      const heading = section === "source" ? "Source" : "Under the hood";
      problems.error(line, `A los: block cannot be under "${heading}".`, "Move it above that heading.");
    }
    const type = token.info.trim().replace(/^los:/, "").split(/\s/)[0] ?? "";
    const read = <S extends z.ZodType>(schema: S): YamlResult<z.output<S>> =>
      readYaml(token.content, schema, problems, { firstLine: line + 1, ownerLine: line });
    const define = (kind: "exercise" | "question", id: string, at: number) => {
      if (defined.has(`${kind} ${id}`)) {
        problems.error(at, `The ${kind} id "${id}" is there twice.`, `Give every ${kind} its own id.`);
      }
      else defines.push({ kind, id, line: at });
      defined.add(`${kind} ${id}`);
    };

    owner.hasBlock = true;
    switch (type) {
      case "board": {
        countVisual(owner, line);
        const { value, lineOf } = read(boardReferenceSchema);
        if (!value) return;
        uses.push({ kind: "board", id: value.id, line: lineOf(["id"]) });
        owner.core.push({ kind: "board", board: value });
        return;
      }
      case "scene": {
        countVisual(owner, line);
        const scene = readScene(read);
        if (scene) owner.core.push({ kind: "scene", scene });
        return;
      }
      case "exercise": {
        const { value, lineOf } = read(exerciseSchema);
        if (!value) return;
        define("exercise", value.id, lineOf(["id"]));
        owner.core.push({ kind: "exercise", exercise: value });
        return;
      }
      case "question": {
        const { value, lineOf } = read(questionSchema);
        if (!value) return;
        define("question", value.id, lineOf(["id"]));
        value.nodes.forEach((id, position) => uses.push({ kind: "node", id, line: lineOf(["nodes", position]) }));
        owner.core.push({ kind: "question", question: value });
        return;
      }
      default:
        problems.error(line, `Unknown block "${token.info.trim()}".`, "Use los:board, los:scene, los:exercise or los:question.");
    }
  }

  function readScene(read: <S extends z.ZodType>(schema: S) => YamlResult<z.output<S>>) {
    // Checking the type and its props in one schema reports both at once, on the right lines.
    const schema = sceneSchema.superRefine((scene, ctx) => {
      const props = Object.hasOwn(scenes, scene.type) ? scenes[scene.type] : undefined;
      if (!props) {
        const fix = `Use one of: ${Object.keys(scenes).join(", ")}.`;
        ctx.addIssue({ code: "custom", path: ["type"], message: `Unknown scene type "${scene.type}".`, params: { fix } });
        return;
      }
      for (const issue of props.safeParse(scene.props).error?.issues ?? []) {
        ctx.addIssue({ ...issue, path: ["props", ...issue.path] });
      }
    });
    return read(schema).value;
  }

  function countVisual(owner: OpenStep, line: number) {
    owner.visuals += 1;
    if (owner.visuals === 2) {
      problems.error(line, `"${owner.title}" has more than one board or scene.`, "Give the second one its own step.");
    }
  }

  function readSources(owner: OpenStep, content: Token[]) {
    const fix = 'Write one source per line: "- source-id, chapter 2, p. 38".';
    if (!content.length) problems.error(owner.headings.get("source") ?? owner.line, `"Source" is empty in "${owner.title}".`, fix);
    let itemLine = 0;
    let used = false;
    let empty = false;
    for (const token of content) {
      const line = (token.map?.[0] ?? 0) + 1;
      if (token.type === "list_item_open" && token.level === 1) {
        itemLine = line;
        used = false;
        empty = true;
      } else if (token.type === "list_item_close" && token.level === 1) {
        if (empty) problems.warning(itemLine, "This source line is empty.", "Remove it, or name a source.");
      } else if (token.type === "inline" && token.level === 3 && itemLine && !used) {
        used = true;
        empty = false;
        readSource(owner, token, line);
      } else if (token.type === "ordered_list_open" || (token.content && token.type !== "inline") || token.type === "inline") {
        empty = false;
        problems.error(line, "This is not a source line.", fix);
      }
    }
  }

  function readSource(owner: OpenStep, token: Token, line: number) {
    const [prefix = "", id = ""] = /^([^\s,:]+)(?:\s*[,:])?\s*/.exec(token.content) ?? [];
    // Without a readable header there is nothing to compare with.
    if (!sources) return;
    if (!sources.has(id)) {
      const known = [...sources.keys()].join(", ");
      const fix = `Start the line with an id from the header${known ? `: ${known}` : ", and add the source there"}.`;
      problems.error(line, `Unknown source "${id}".`, fix);
      return;
    }
    const source = sources.get(id);
    // It is in the header, but with a mistake that is reported there.
    if (!source) return;
    const [first, ...rest] = token.children ?? [];
    if (first) first.content = first.content.slice(prefix.length);
    owner.sources.push({ source, detail: markdown.renderInline(first ? [first, ...rest] : rest) });
  }
}

function readHeader(text: string, problems: FileProblems) {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(source);
  if (!match) {
    problems.error(1, "The lesson has no header.", "Start the file with --- , the fields, and --- again.");
    return { header: undefined, sources: undefined, body: source };
  }
  const result = readYaml(match[1] ?? "", lessonFrontmatterSchema, problems, { firstLine: 2, ownerLine: 1 });
  checkFileName(result, problems);

  // Steps are still checked when another header field is wrong, so read the sources on their own.
  const written = result.valueAt(["sources"]);
  const sources = Array.isArray(written) ? new Map<string, Source | undefined>() : undefined;
  for (const [position, entry] of (Array.isArray(written) ? written : []).entries()) {
    const id = result.valueAt(["sources", position, "id"]);
    if (typeof id !== "string") continue;
    if (sources?.has(id)) {
      const line = result.lineOf(["sources", position, "id"]);
      problems.error(line, `The source id "${id}" is there twice.`, "Give every source its own id.");
    }
    sources?.set(id, sourceSchema.safeParse(entry).data);
  }
  // Blank lines in place of the header keep every line number right.
  const lineCount = match[0].split("\n").length - 1;
  return { header: result.value, sources, body: "\n".repeat(lineCount) + source.slice(match[0].length) };
}

function isTyped(token: Token): boolean {
  return /^los\b/.test(token.info.trim());
}

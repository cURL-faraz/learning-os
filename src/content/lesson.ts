import { z } from "zod";
import { countWords, plainText, readMarkdown, type Token } from "./markdown";
import { hasErrors, type Problem } from "./problems";
import {
  boardReferenceSchema,
  exerciseSchema,
  knownScenes,
  lessonHeaderSchema,
  questionSchema,
  sceneSchema,
  type Lesson,
  type Part,
  type SceneTypes,
  type Source,
  type Step,
} from "./schemas";
import { readYaml, type YamlResult } from "./yaml";

const MAX_CORE_WORDS = 90;
const WORDS_PER_MINUTE = 200;

export interface Mention {
  kind: "lesson" | "board" | "node" | "exercise" | "question";
  id: string;
  line: number;
}

export interface ParsedFile<T> {
  /** Missing when the file has an error. */
  value: T | undefined;
  /** Every problem inside this file. */
  problems: Problem[];
  /** Ids this file uses from other files. */
  uses: Mention[];
  /** Ids this file defines that must be unique in the vault, or that others may use. */
  defines: Mention[];
}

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
  const problems: Problem[] = [];
  const uses: Mention[] = [];
  const defines: Mention[] = [];
  const add = (severity: Problem["severity"], line: number, message: string, fix: string) => {
    problems.push({ severity, file, line, message, fix });
  };

  const { header, sources, body } = readHeader();
  const markdown = readMarkdown(body, file);
  problems.push(...markdown.problems);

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
    if (token.type === "fence") checkFence(token, line);

    if (token.type === "heading_open" && token.level === 0) {
      const title = plainText(tokens.slice(index + 1, index + 2)).trim();
      if (openHeading(token.tag, title, line)) {
        index += 2;
        continue;
      }
    }
    if (!step) {
      if (!textBeforeSteps) add("error", line, "There is text before the first step.", 'Start with a "## Step title" line.');
      textBeforeSteps = true;
      continue;
    }
    if (token.type === "fence" && token.level === 0 && isTyped(token)) readBlock(step, token, line);
    else buffer.push(token);
  }
  closeStep();
  if (!steps.length && !textBeforeSteps) add("error", 1, "The lesson has no steps.", 'Add a "## Step title" line.');

  problems.sort((a, b) => a.line - b.line);
  const value = header && !hasErrors(problems) ? { ...header, steps } : undefined;
  return { value, problems, uses, defines };

  function readHeader() {
    const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const match = /^---\n([\s\S]*?\n)---[ \t]*(?:\n|$)/.exec(source);
    if (!match) {
      add("error", 1, "The lesson has no header.", "Start the file with --- , the fields, and --- again.");
      return { header: undefined, sources: undefined, body: source };
    }
    const result = readYaml(match[1] ?? "", lessonHeaderSchema, { file, firstLine: 2, ownerLine: 1 });
    problems.push(...result.problems);
    checkFileName(result, file, problems);

    // Steps are still checked when another header field is wrong, so read the sources on their own.
    const loose = z.object({ sources: z.array(z.looseObject({ id: z.string() })) }).safeParse(result.raw).data;
    loose?.sources.forEach(({ id }, position) => {
      if (loose.sources.findIndex((other) => other.id === id) !== position) {
        const at = result.lineOf(["sources", position, "id"]);
        add("error", at, `The source id "${id}" is there twice.`, "Give every source its own id.");
      }
    });
    // Blank lines in place of the header keep every line number right.
    const lineCount = match[0].split("\n").length - 1;
    return {
      header: result.value,
      sources: loose?.sources as Source[] | undefined,
      body: "\n".repeat(lineCount) + source.slice(match[0].length),
    };
  }

  /** Returns false for a heading that is ordinary text. */
  function openHeading(tag: string, title: string, line: number): boolean {
    const reserved = /^sources?:?$/i.test(title)
      ? "Source"
      : /^under[ -]the[ -]hood:?$/i.test(title)
        ? "Under the hood"
        : undefined;
    if (reserved && (tag !== "h3" || title !== reserved)) {
      add("error", line, `"${title}" looks like a reserved heading.`, `Write it as "### ${reserved}".`);
    }
    if (reserved) {
      const next = reserved === "Source" ? "source" : "underTheHood";
      if (!step) return false;
      closeSection();
      section = next;
      if (step.headings.has(next)) {
        add("error", line, `This step has "${reserved}" twice.`, "Join the two parts.");
      }
      step.headings.set(next, line);
      return true;
    }
    if (tag === "h1") {
      add("error", line, "A # heading has no place in a lesson.", "Use ## to start a step; the title is in the header.");
      return true;
    }
    if (tag !== "h2") return false;
    closeStep();
    if (!title) add("error", line, "This step has no title.", "Write a title after ##.");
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
      add("error", line, `The step "${title}" is empty.`, "Add its text or a block, or remove the heading.");
    }
    const hoodLine = headings.get("underTheHood");
    if (hoodLine && !underTheHood.length) {
      add("error", hoodLine, `"Under the hood" is empty in "${title}".`, "Add its text or remove the heading.");
    }
    if (words > MAX_CORE_WORDS) {
      const fix = 'Shorten it, split the step, or move detail to "### Under the hood".';
      add("warning", line, `The core text of "${title}" has ${words} words; the aim is ${MAX_CORE_WORDS}.`, fix);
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

  function checkFence(token: Token, line: number) {
    const last = markdown.lines[(token.map?.[1] ?? 0) - 1] ?? "";
    const closed = (token.map?.[1] ?? 0) > line && /^[\s>]*(`{3,}|~{3,})\s*$/.test(last);
    if (!closed) {
      add("error", line, "This block is never closed.", `Add a line with ${token.markup} after it.`);
    }
    if (isTyped(token) && token.level > 0) {
      add("error", line, "A los: block cannot be inside a list or a quote.", "Move it to the start of the line.");
    }
  }

  function readBlock(owner: OpenStep, token: Token, line: number) {
    if (section === "core") flushText();
    else {
      const heading = section === "source" ? "Source" : "Under the hood";
      add("error", line, `A los: block cannot be under "${heading}".`, "Move it above that heading.");
    }
    const type = token.info.trim().replace(/^los:/, "").split(/\s/)[0] ?? "";
    const read = <S extends z.ZodType>(schema: S): YamlResult<z.output<S>> => {
      const result = readYaml(token.content, schema, { file, firstLine: line + 1, ownerLine: line });
      problems.push(...result.problems);
      return result;
    };
    const define = (kind: "exercise" | "question", id: string, at: number) => {
      if (defines.some((other) => other.kind === kind && other.id === id)) {
        add("error", at, `The ${kind} id "${id}" is there twice.`, `Give every ${kind} its own id.`);
      } else defines.push({ kind, id, line: at });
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
        add("error", line, `Unknown block "los:${type}".`, "Use los:board, los:scene, los:exercise or los:question.");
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
      add("error", line, `"${owner.title}" has more than one board or scene.`, "Give the second one its own step.");
    }
  }

  function readSources(owner: OpenStep, content: Token[]) {
    const fix = 'Write one source per line: "- source-id, chapter 2, p. 38".';
    if (!content.length) add("error", owner.headings.get("source") ?? owner.line, `"Source" is empty in "${owner.title}".`, fix);
    let itemLine = 0;
    let used = false;
    for (const token of content) {
      const line = (token.map?.[0] ?? 0) + 1;
      if (token.type === "list_item_open" && token.level === 1) {
        itemLine = line;
        used = false;
      } else if (token.type === "inline" && token.level === 3 && itemLine && !used) {
        used = true;
        readSource(owner, token, line);
      } else if (token.type === "ordered_list_open" || (token.content && token.type !== "inline") || token.type === "inline") {
        add("error", line, "This is not a source line.", fix);
      }
    }
  }

  function readSource(owner: OpenStep, token: Token, line: number) {
    const [prefix = "", id = ""] = /^([^\s,:]+)(?:\s*[,:])?\s*/.exec(token.content) ?? [];
    const source = sources?.find((candidate) => candidate.id === id);
    if (!source) {
      // Without a readable header there is nothing to compare with.
      if (!sources) return;
      const known = sources.map((candidate) => candidate.id).join(", ");
      const fix = `Start the line with an id from the header${known ? `: ${known}` : ", and add the source there"}.`;
      add("error", line, `Unknown source "${id}".`, fix);
      return;
    }
    const [first, ...rest] = token.children ?? [];
    if (first) first.content = first.content.slice(prefix.length);
    owner.sources.push({ source, detail: markdown.renderInline(first ? [first, ...rest] : rest) });
  }
}

function isTyped(token: Token): boolean {
  return /^los\b/.test(token.info.trim());
}

/** The app finds a file by its name, so the id inside must be the same. */
export function checkFileName(result: YamlResult<unknown>, file: string, problems: Problem[]): void {
  const expected = /^(?:Lessons\/([^/]+)\/lesson\.md|Roadmaps\/([^/]+)\.yaml)$/.exec(file);
  const name = expected?.[1] ?? expected?.[2];
  const id = z.object({ id: z.string() }).safeParse(result.raw).data?.id;
  if (name === undefined || id === undefined || id === name) return;
  problems.push({
    severity: "error",
    file,
    line: result.lineOf(["id"]),
    message: `The id "${id}" does not match the name "${name}".`,
    fix: "Make the two the same.",
  });
}

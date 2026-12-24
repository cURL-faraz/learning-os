import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node, type Pair, type YAMLMap } from "yaml";
import type { z } from "zod";
import type { FileProblems } from "./problems";

type Path = readonly PropertyKey[];

export interface YamlResult<T> {
  /** Missing when something is wrong with it. */
  value: T | undefined;
  /** False when the text is not YAML at all, so nothing in it can be looked at. */
  readable: boolean;
  /** What the YAML says at a path, before the schema. */
  valueAt: (path: Path) => unknown;
  lineOf: (path: Path) => number;
}

const MAX_DEPTH = 50;

/** Reads YAML that starts on `firstLine` of a file. A missing field is reported on `ownerLine`. */
export function readYaml<S extends z.ZodType>(
  text: string,
  schema: S,
  problems: FileProblems,
  at: { firstLine: number; ownerLine: number },
): YamlResult<z.output<S>> {
  const lineCounter = new LineCounter();
  // The library compares every key with every other one, which takes minutes for a large file.
  const document = parseDocument(text, { lineCounter, prettyErrors: false, stringKeys: true, uniqueKeys: false });
  const lineAt = (offset: number) => at.firstLine + Math.max(lineCounter.linePos(offset).line, 1) - 1;
  const locate = createLocator(document.contents);
  const lineOf = (path: Path) => {
    const { offset } = locate(path);
    return offset === undefined ? at.ownerLine : lineAt(offset);
  };
  const unreadable = { value: undefined, readable: false, valueAt: () => undefined, lineOf };
  const tooDeep = (line: number) => {
    problems.error(line, "The values here are nested too deeply.", "Use fewer brackets or levels of indentation.");
  };

  for (const { message, pos } of [...document.errors, ...document.warnings]) {
    if (message.includes("call stack")) {
      tooDeep(at.ownerLine);
      return unreadable;
    }
    problems.error(
      lineAt(pos[0]),
      `This is not valid YAML: ${message}${message.endsWith(".") ? "" : "."}`,
      "Check the indentation, and put quotes around text that contains : or # or starts with a symbol.",
    );
  }
  if (document.errors.length || document.warnings.length) return unreadable;

  let sound = true;
  const open: { node: unknown; depth: number }[] = [{ node: document.contents, depth: 0 }];
  for (let next = open.pop(); next; next = open.pop()) {
    const { node, depth } = next;
    const isCollection = isMap(node) || isSeq(node);
    if (isCollection && depth > MAX_DEPTH) {
      tooDeep(lineAt(node.range?.[0] ?? 0));
      return unreadable;
    }
    if (isSeq(node)) for (const item of node.items) open.push({ node: item, depth: depth + 1 });
    if (!isMap(node)) continue;
    const keys = new Set<unknown>();
    for (const { key, value } of node.items) {
      open.push({ node: value, depth: depth + 1 });
      if (!isScalar(key)) continue;
      if (keys.has(key.value)) {
        problems.error(lineAt(key.range?.[0] ?? 0), `The field "${String(key.value)}" is there twice.`, "Remove one of the two.");
        sound = false;
      }
      keys.add(key.value);
    }
  }
  if (!sound) return unreadable;

  let raw: unknown;
  try {
    raw = document.toJS();
  } catch {
    problems.error(at.ownerLine, "The YAML aliases cannot be followed.", "Write the values out instead of using & and *.");
    return unreadable;
  }
  const valueAt = (path: Path) => path.reduce(fieldOf, raw);

  const result = schema.safeParse(raw);
  for (const issue of result.error?.issues ?? []) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        const fix = "Remove it or correct its name; docs/spec has the format.";
        problems.error(lineOf([...issue.path, key]), `Unknown field "${key}".`, fix);
      }
    } else {
      const { node } = locate(issue.path);
      const written = isScalar(node) ? node.source : undefined;
      problems.error(lineOf(issue.path), ...explain(issue, valueAt(issue.path), written));
    }
  }
  return { value: result.data, readable: true, valueAt, lineOf };
}

/**
 * Finds the deepest part of a path that exists: its offset, which is missing when not even the start
 * is there, and its node when all of the path is there.
 */
function createLocator(root: Node | null) {
  const indexes = new WeakMap<YAMLMap, Map<unknown, Pair>>();
  const pairOf = (map: YAMLMap, key: PropertyKey) => {
    let index = indexes.get(map);
    if (!index) {
      index = new Map(map.items.map((pair) => [isScalar(pair.key) ? pair.key.value : undefined, pair]));
      indexes.set(map, index);
    }
    return index.get(key);
  };
  return (path: Path): { offset: number | undefined; node: unknown } => {
    let node: unknown = root;
    let offset: number | undefined;
    for (const key of path) {
      if (isMap(node)) {
        const pair = pairOf(node, key);
        if (!pair) return { offset, node: undefined };
        if (isScalar(pair.key)) offset = pair.key.range?.[0] ?? offset;
        node = pair.value;
      } else if (isSeq(node) && typeof key === "number" && key < node.items.length) {
        node = node.items[key];
        if (isScalar(node) || isMap(node) || isSeq(node)) offset = node.range?.[0] ?? offset;
      } else return { offset, node: undefined };
    }
    return { offset, node };
  };
}

function fieldOf(value: unknown, key: PropertyKey): unknown {
  return typeof value === "object" && value !== null && Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
}

function nameOf(path: Path): string {
  const field = path.findLast((key) => typeof key === "string");
  const last = path.at(-1);
  if (field === undefined) return "This";
  return typeof last === "number" ? `Entry ${last + 1} of "${field}"` : `"${field}"`;
}

const kinds: Record<string, string> = {
  string: "text",
  int: "a whole number",
  number: "a number",
  array: "a list",
  object: "a set of fields",
  record: "a set of fields",
};

/** `written` is the value as it stands in the file: 1.10, where `value` is 1.1. */
function explain(issue: z.core.$ZodIssue, value: unknown, written?: string): [message: string, fix: string] {
  const name = nameOf(issue.path);
  const field = String(issue.path.at(-1));
  switch (issue.code) {
    case "custom": {
      const fix: unknown = issue.params?.["fix"];
      return [issue.message, typeof fix === "string" ? fix : "Correct it."];
    }
    case "invalid_type": {
      const wanted = kinds[issue.expected] ?? issue.expected;
      if (value === undefined) return [`${name} is missing.`, `Add "${field}:" with ${wanted}.`];
      if (issue.expected === "string" && written) {
        return [`${name} must be text.`, `Put quotes around it: "${written}".`];
      }
      return [`${name} must be ${wanted}.`, `Write ${wanted} here.`];
    }
    case "invalid_union":
      return [
        value === undefined ? `${name} is missing or not one of the known kinds.` : `${name} has an unknown value.`,
        `Use ${name}: single, multiple or short.`,
      ];
    case "invalid_value":
      return [
        value === undefined ? `${name} is missing.` : `${name} has an unknown value.`,
        `Use one of: ${issue.values.map(String).join(", ")}.`,
      ];
    case "too_small":
      return [
        `${name} is too ${issue.origin === "array" || issue.origin === "string" ? "short" : "small"}.`,
        `The minimum is ${issue.minimum}.`,
      ];
    case "too_big":
      return issue.origin === "string"
        ? [`${name} is too long.`, `The maximum is ${issue.maximum} characters.`]
        : [`${name} is too big.`, `The maximum is ${issue.maximum}.`];
    case "invalid_format":
    case "invalid_key":
    case "invalid_element":
    case "not_multiple_of":
    case "unrecognized_keys":
      return [`${name} ${issue.message}.`, "Correct the value."];
  }
}

import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from "yaml";
import type { z } from "zod";
import type { Problem } from "./problems";

type Path = readonly PropertyKey[];

export interface YamlResult<T> {
  /** Missing when something is wrong with it. */
  value: T | undefined;
  /** What the YAML said, before the schema. */
  raw: unknown;
  problems: Problem[];
  lineOf: (path: Path) => number;
}

/** Reads YAML that starts on `firstLine` of a file. A missing field is reported on `ownerLine`. */
export function readYaml<S extends z.ZodType>(
  text: string,
  schema: S,
  at: { file: string; firstLine: number; ownerLine: number },
): YamlResult<z.output<S>> {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter, prettyErrors: false, stringKeys: true });
  const lineAt = (offset: number) => at.firstLine + Math.max(lineCounter.linePos(offset).line, 1) - 1;
  const lineOf = (path: Path) => {
    const offset = locate(document.contents, path);
    return offset === undefined ? at.ownerLine : lineAt(offset);
  };
  const problem = (line: number, message: string, fix: string): Problem => ({
    severity: "error",
    file: at.file,
    line,
    message,
    fix,
  });

  const broken = [...document.errors, ...document.warnings].map((error) =>
    problem(
      lineAt(error.pos[0]),
      `This is not valid YAML: ${error.message}${error.message.endsWith(".") ? "" : "."}`,
      "Check the indentation, and put quotes around text that contains : or # or starts with a symbol.",
    ),
  );
  if (broken.length) return { value: undefined, raw: undefined, problems: broken, lineOf };

  let raw: unknown;
  try {
    raw = document.toJS();
  } catch {
    const fix = "Write the values out instead of using & and *.";
    const problems = [problem(at.ownerLine, "The YAML aliases cannot be followed.", fix)];
    return { value: undefined, raw: undefined, problems, lineOf };
  }

  const result = schema.safeParse(raw);
  const problems = (result.error?.issues ?? []).flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map((key) =>
          problem(
            lineOf([...issue.path, key]),
            `Unknown field "${key}".`,
            "Remove it or correct its name; docs/spec has the format.",
          ),
        )
      : [problem(lineOf(issue.path), ...explain(issue, raw))],
  );
  return { value: result.data, raw, problems, lineOf };
}

/** Offset of the deepest part of `path` that exists; undefined when not even its start does. */
function locate(root: Node | null, path: Path): number | undefined {
  let node: unknown = root;
  let offset: number | undefined;
  for (const key of path) {
    if (isMap(node)) {
      const pair = node.items.find((item) => isScalar(item.key) && item.key.value === key);
      if (!pair) break;
      offset = isScalar(pair.key) ? pair.key.range?.[0] : offset;
      node = pair.value;
    } else if (isSeq(node) && typeof key === "number") {
      const item = node.items[key] as Node | undefined;
      if (!item) break;
      offset = item.range?.[0] ?? offset;
      node = item;
    } else break;
    if (isAlias(node)) break;
  }
  return offset;
}

function valueAt(raw: unknown, path: Path): unknown {
  return path.reduce<unknown>(
    (value, key) =>
      typeof value === "object" && value !== null ? (value as Record<PropertyKey, unknown>)[key] : undefined,
    raw,
  );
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

function explain(issue: z.core.$ZodIssue, raw: unknown): [message: string, fix: string] {
  const name = nameOf(issue.path);
  const value = valueAt(raw, issue.path);
  const field = String(issue.path.at(-1));
  switch (issue.code) {
    case "custom": {
      const fix: unknown = issue.params?.["fix"];
      return [issue.message, typeof fix === "string" ? fix : "Correct it."];
    }
    case "invalid_type": {
      const wanted = kinds[issue.expected] ?? issue.expected;
      if (value === undefined) return [`${name} is missing.`, `Add "${field}:" with ${wanted}.`];
      if (issue.expected === "string" && (typeof value === "number" || typeof value === "boolean")) {
        return [`${name} must be text.`, `Put quotes around it: "${value}".`];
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
      return [`${name} is too big.`, `The maximum is ${issue.maximum}.`];
    case "invalid_format":
    case "invalid_key":
    case "invalid_element":
    case "not_multiple_of":
    case "unrecognized_keys":
      return [`${name} ${issue.message}.`, "Correct the value."];
  }
}

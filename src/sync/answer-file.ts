import { isAlias, isMap, isNode, isScalar, parseDocument, visit } from "yaml";

export const maxAnswerBytes = 16_384;

/** What became of a file that was taken in. For any other this is the reason. */
export const taken = "taken";

export type AnswerFile = { ok: true; content: unknown } | { ok: false; reason: string };

/** The ref in `questions/YYYY-MM-DD-<ref>.yaml`, or null when that is not its name. */
export function refOf(path: string): string | null {
  const [, date = "", ref = ""] = /^questions\/(\d{4}-\d{2}-\d{2})-([a-z\d]{2,16})\.yaml$/.exec(path) ?? [];
  const day = new Date(`${date}T00:00:00Z`);
  return ref && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date) ? ref : null;
}

/**
 * Reads the YAML of an answer, with the rules of the exchange. What is in the fields is for `takeAnswer`
 * to check. A reason never repeats what is in the file.
 */
export function readAnswerFile(ref: string, bytes: Uint8Array): AnswerFile {
  const refuse = (reason: string): AnswerFile => ({ ok: false, reason });
  if (bytes.byteLength > maxAnswerBytes) return refuse("It is larger than 16 KB");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return refuse("It is not text in UTF-8");
  }
  try {
    const document = parseDocument(text, { version: "1.2", schema: "core", strict: true, uniqueKeys: true, merge: false, prettyErrors: false, logLevel: "error" });
    if (document.errors.length || document.warnings.length || /^%/m.test(text.split(/^---/m)[0] ?? "")) return refuse("It is not valid YAML");
    const odd: unknown[] = [];
    visit(document, (_, node) => {
      if (!isNode(node)) return;
      const isOdd = isAlias(node) || Boolean(node.anchor) || Boolean(node.tag);
      if (isOdd || (isMap(node) && node.items.some(({ key }) => !isScalar(key) || typeof key.value !== "string"))) odd.push(node);
    });
    if (odd.length) return refuse("It uses anchors, aliases, tags or odd field names, which are not allowed");
    const content = document.toJS() as unknown;
    const named = typeof content === "object" && content !== null && Object.hasOwn(content, "ref") ? (content as { ref: unknown }).ref : undefined;
    return named === ref ? { ok: true, content } : refuse("Its ref is not the one in its name");
  } catch {
    return refuse("It cannot be read, for example because it is nested too deeply");
  }
}

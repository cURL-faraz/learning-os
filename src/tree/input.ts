export const TREE_LIMITS = { bytes: 1024 * 1024, lines: 20_000, levels: 30 } as const;

/** Why a whole file cannot be used. The message is written for the learner. */
export class TreeError extends Error {
  override name = "TreeError";
  constructor(
    readonly code: "empty" | "not-text" | "too-large" | "too-deep",
    message: string,
  ) {
    super(message);
  }
}

// Everything a text file has no use for. Refusing it also keeps terminal commands out of the report.
const CONTROL = /[\0-\x08\x0b\x0e-\x1f\x7f-\x9f]/;

/** The lines of a file. A line break at the very end does not start another line. */
export function readLines(input: string | Uint8Array): string[] {
  const size = typeof input === "string" ? input.length : input.byteLength;
  if (size > TREE_LIMITS.bytes) {
    throw new TreeError("too-large", `The file is larger than ${TREE_LIMITS.bytes / 1024} KB. Split it into smaller trees.`);
  }
  const text = (typeof input === "string" ? input : decode(input)).replace(/^\uFEFF/, "");
  const lines = text.split(/\r\n|\n|\r/);
  if (lines.at(-1) === "") lines.pop();
  if (lines.length > TREE_LIMITS.lines) {
    throw new TreeError("too-large", `The file has more than ${TREE_LIMITS.lines} lines. Split it into smaller trees.`);
  }
  const broken = lines.findIndex((line) => CONTROL.test(line));
  if (broken !== -1) {
    throw new TreeError("not-text", `Line ${broken + 1} holds control characters, so this is not a plain text file. Save the outline as plain text.`);
  }
  return lines;
}

function decode(bytes: Uint8Array): string {
  const [first, second] = bytes;
  const encoding = first === 0xff && second === 0xfe ? "utf-16le" : first === 0xfe && second === 0xff ? "utf-16be" : "utf-8";
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new TreeError("not-text", "This is not a text file, or not one in UTF-8. Save the outline as plain text in UTF-8.");
  }
}

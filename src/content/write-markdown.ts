import { withoutHidden } from "@/text";
import { nestHeadings, readMarkdown, type Token } from "./markdown";
import { FileProblems } from "./problems";

// Markdown for a file that is opened in Obsidian. Whatever a text holds, it stays text there: no link,
// tag, comment, formula, embed or plugin block, and nothing in it reaches the rest of the file.

/** Those that only colour the code. Plugins run others, such as `dataviewjs`. */
const languages = new Set(["python", "py", "javascript", "js", "typescript", "ts", "json", "yaml", "bash", "sh", "sql", "html", "css", "text"]);

/** Obsidian's signs count too: `[[link]]`, `==marked==`, `%%comment%%`, `$formula$`, `#tag` and `^block`. The Templater plugin runs `<%`. */
const escapeSigns = (text: string) =>
  text
    .replace(/[\\`*[\]<|~$^]|={2,}|%{2,}|(?<=<)%/g, (signs) => signs.replace(/./g, "\\$&"))
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/(?<![\p{L}\p{N}/])#/gu, "\\#")
    .replace(/&(?=#?\w+;)/g, "\\&");
const escapeLineStarts = (text: string) => text.replace(/^[-+>=]/gm, "\\$&").replace(/^(\d+)([.)])(?=\s|$)/gm, "$1\\$2");

/** Plain text, line by line as it was written. */
export function escapeMarkdown(text: string): string {
  const indented = withoutHidden(text.replace(/\r\n?/g, "\n")).replace(/^[ \t]+/gm, (space) => "\u00a0".repeat(space.replaceAll("\t", "    ").length));
  return escapeLineStarts(escapeSigns(indented));
}

const ticksFor = (code: string, least: number) => "`".repeat(Math.max(least, ...Array.from(code.matchAll(/`+/g), ([ticks]) => ticks.length + 1)));

/** Nothing can be escaped in code, and Templater runs `<%` there too, so a space parts it. */
const cleanCode = (code: string) => withoutHidden(code.replace(/\r\n?/g, "\n")).replace(/<(?=%)/g, "< ");

/** Longer fences than any in the code, so that it cannot end its block. */
export function codeBlock(written: string, language = ""): string {
  const code = cleanCode(written);
  const fence = ticksFor(code, 3);
  return `${fence}${languages.has(language) ? language : ""}\n${code.replace(/\n+$/, "")}\n${fence}`;
}

function inlineCode(written: string): string {
  const code = cleanCode(written);
  // Two ticks with nothing between them would open code.
  if (!code) return "";
  // The Dataview plugin runs inline code that starts like this.
  if (/^\s*\$?=/.test(code)) return escapeSigns(code);
  const ticks = ticksFor(code, 1);
  const isPadded = /^`|`$|^ .*\S.* $/.test(code);
  return isPadded ? `${ticks} ${code} ${ticks}` : `${ticks}${code}${ticks}`;
}

function writeInline(tokens: readonly Token[], isCell = false): string {
  const text = tokens
    .map(({ type, content }) => {
      if (type === "softbreak") return "\n";
      if (type === "hardbreak") return "  \n";
      if (type.startsWith("strong_")) return "**";
      if (type.startsWith("em_")) return "*";
      if (type.startsWith("s_")) return "~~";
      if (type === "code_inline") return isCell ? inlineCode(content).replace(/(?<!\\)\|/g, "\\|") : inlineCode(content);
      return escapeSigns(withoutHidden(content));
    })
    .join("");
  return escapeLineStarts(text);
}

const prefixLines = (text: string, first: string, rest: string) => text.split("\n").map((line, index) => ((index ? (line && rest) : first) + line).trimEnd()).join("\n");
export const quoteBlock = (markdown: string) => markdown.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");

/** Each token at the top with everything up to its end. */
function groups(tokens: readonly Token[]): { token: Token; inner: readonly Token[] }[] {
  const found: { token: Token; inner: readonly Token[] }[] = [];
  let [depth, start] = [0, 0];
  tokens.forEach((token, index) => {
    if (depth === 0) start = index;
    depth += token.nesting;
    const first = tokens[start];
    if (depth === 0 && first) found.push({ token: first, inner: tokens.slice(start + 1, index) });
  });
  return found;
}

function writeBlocks(tokens: readonly Token[], isTight = false): string {
  return groups(tokens).map(({ token, inner }) => writeBlock(token, inner)).filter((block) => block !== "").join(isTight ? "\n" : "\n\n");
}

function writeBlock(token: Token, inner: readonly Token[]): string {
  const text = () => writeInline(inner[0]?.children ?? []);
  switch (token.type) {
    case "paragraph_open":
      return text();
    case "heading_open":
      return text() && `${"#".repeat(Number(token.tag.slice(1)))} ${text()}`;
    case "blockquote_open":
      return quoteBlock(writeBlocks(inner));
    case "bullet_list_open":
    case "ordered_list_open": {
      const isTight = !inner.some(({ type, hidden }) => type === "paragraph_open" && !hidden);
      const start = token.type === "ordered_list_open" ? Number(token.attrGet("start") ?? 1) : null;
      return groups(inner)
        .map((item, index) => {
          const marker = start === null ? "- " : `${start + index}. `;
          return prefixLines(writeBlocks(item.inner, isTight), marker, " ".repeat(marker.length));
        })
        .join(isTight ? "\n" : "\n\n");
    }
    case "table_open": {
      const rows = inner.flatMap(({ type }, index) => {
        if (type !== "tr_open") return [];
        const end = inner.findIndex((other, at) => at > index && other.type === "tr_close");
        return [inner.slice(index, end).flatMap((cell) => (cell.type === "inline" ? writeInline(cell.children ?? [], true) : []))];
      });
      const [head = [], ...body] = rows;
      return [head, head.map(() => "---"), ...body].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
    }
    case "fence":
    case "code_block":
      return codeBlock(token.content, /^[\w+#-]+/.exec(token.info)?.[0].toLowerCase());
    case "hr":
      return "***";
    default:
      return escapeMarkdown(token.content);
  }
}

/**
 * Markdown that someone wrote, to stand inside a file under a heading of the level `above`. It reads there
 * as `readForeignMarkdown` shows it.
 */
export function rewriteMarkdown(text: string, above = 3): string {
  const { tokens } = readMarkdown(text, new FileProblems(""), { hasLinks: false });
  nestHeadings(tokens, above);
  return writeBlocks(tokens);
}

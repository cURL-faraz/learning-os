import MarkdownIt from "markdown-it";
import { lineReader } from "./lines";
import type { FileProblems } from "./problems";

export type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

export interface Markdown {
  tokens: Token[];
  /** HTML that is safe to insert in a page. */
  render: (tokens: Token[]) => string;
  renderInline: (children: Token[]) => string;
}

const obsidianLink = /!?\[\[[^[\]\n]+\]\]/g;
/** Inline code up to this length fits one line on a phone, also in a list. */
const shortCode = 24;
export const htmlTag = /<(?:\/?[a-z][^<>]*>|!--)/i;

/**
 * The parser never lets raw HTML through (`html: false` shows it as text), and a link that does not
 * go to http, https or a mail address is an error, so the output needs no sanitiser.
 */
export function readMarkdown(text: string, problems: FileProblems, { hasLinks = true } = {}): Markdown {
  const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
  // A line of dashes under text is a divider, not a second way to write a step title.
  markdown.disable("lheading");
  if (!hasLinks) markdown.disable(["link", "image", "autolink", "reference"]);
  // Every address is let through here and judged in `inspectInline`, where its line is known.
  markdown.validateLink = () => true;

  // The parser does not say where in a paragraph a link or an image starts.
  const starts = new WeakMap<Token, number>();
  const { State } = markdown.inline;
  markdown.inline.State = class extends State {
    override push(...parameters: Parameters<InstanceType<typeof State>["push"]>) {
      const token = super.push(...parameters);
      starts.set(token, this.pos);
      return token;
    }
  };

  // Same work as the built-in rule, but remembers which lines are being read. In a table only the
  // rows know their line, not the cells.
  markdown.core.ruler.at("inline", (state) => {
    let line = 1;
    state.tokens.forEach((token, index) => {
      if (token.map) line = token.map[0] + 1;
      if (token.type !== "inline") return;
      token.children ??= [];
      state.md.inline.parse(token.content, state.md, state.env, token.children);
      inspectInline(token.content, token.children, line);
      if (state.tokens[index - 1]?.type === "paragraph_open") findLostHeadings(token.content, line);
    });
  });

  function inspectInline(content: string, children: Token[], firstLine: number) {
    const lineAt = lineReader(content, firstLine);
    let at = 0;
    let commentSeen = false;
    const findText = (found: string) => {
      const position = content.indexOf(found, at);
      return lineAt(position < 0 ? at : position);
    };
    for (const token of children) {
      if (token.type !== "text") at = starts.get(token) ?? at;
      if (token.type === "image") {
        problems.error(lineAt(at), "Images are not supported in lessons.", "Use a los:board or los:scene block.");
      }
      // Leaving code out of the direction of the text around it needs a direction of its own.
      if (token.type === "code_inline") {
        token.attrSet("dir", "auto");
        if (token.content.length <= shortCode) token.attrSet("data-short", "");
      }
      if (token.type === "link_open") {
        const address = String(token.attrGet("href") ?? "");
        if (!/^(https?:\/\/|mailto:)/i.test(address)) {
          token.attrSet("href", "");
          const written = markdown.normalizeLinkText(address);
          const message = written ? `The link to "${written}" cannot be used here.` : "This link has no address.";
          problems.error(lineAt(at), message, "Use a full https:// address. A picture belongs in a los:board block.");
        }
        token.attrSet("target", "_blank");
        token.attrSet("rel", "noopener noreferrer");
      }
      if (token.type !== "text" || !problems.takesWarnings) continue;
      const tag = htmlTag.exec(token.content)?.[0];
      if (tag) {
        const fix = "Write it in Markdown, or put it in backticks if the learner should see it.";
        problems.warning(findText(tag), `HTML such as "${tag}" is shown as plain text.`, fix);
      }
      for (const [link] of token.content.matchAll(obsidianLink)) {
        const kind = link.startsWith("!") ? "embed" : "link";
        const fix = kind === "embed" ? "Use a los:board or los:scene block." : "Write the name as plain text, or link to a full https:// address.";
        problems.warning(findText(link), `The Obsidian ${kind} "${link}" is shown as plain text.`, fix);
      }
      if (!commentSeen && token.content.includes("%%")) {
        commentSeen = true;
        problems.warning(findText("%%"), "Obsidian comments (%%) are shown to the learner.", "Remove the comment.");
      }
    }
  }

  function findLostHeadings(content: string, firstLine: number) {
    if (!problems.takesWarnings) return;
    const lineAt = lineReader(content, firstLine);
    for (const { 0: found, 1: marks = "", index } of content.matchAll(/^(#{2,6})[^#\s].*/gm)) {
      const fix = `Put a space after ${marks}, or a backslash before it if it is ordinary text.`;
      problems.warning(lineAt(index), `"${found}" looks like a heading, but is shown as text.`, fix);
    }
  }

  markdown.core.ruler.push("direction", (state) => {
    state.tokens.forEach((token, index) => {
      // A list item takes its direction from its first paragraph, so that one has none itself.
      const firstInItem = state.tokens[index - 1]?.type === "list_item_open";
      const isBlock = /^(paragraph|heading|list_item|th|td)_open$/.test(token.type);
      if (isBlock && !(token.type === "paragraph_open" && firstInItem)) token.attrSet("dir", "auto");
    });
  });

  const { escapeHtml } = markdown.utils;
  const codeBlock = (tokens: Token[], index: number) => {
    const token = tokens[index];
    const language = /^[\w+#-]+/.exec(token?.info ?? "")?.[0];
    const attribute = language ? ` class="language-${escapeHtml(language)}"` : "";
    return `<pre dir="ltr" data-scrolls><code${attribute}>${escapeHtml(token?.content ?? "")}</code></pre>\n`;
  };
  markdown.renderer.rules["fence"] = codeBlock;
  markdown.renderer.rules["code_block"] = codeBlock;
  // A wide table scrolls inside itself instead of making the page wider.
  markdown.renderer.rules["table_open"] = () => "<div data-scrolls><table>\n";
  markdown.renderer.rules["table_close"] = () => "</table></div>\n";
  markdown.renderer.rules["image"] = (tokens, index) => escapeHtml(tokens[index]?.content ?? "");

  const tokens = markdown.parse(text, {});
  return {
    tokens,
    render: (part) => markdown.renderer.render(part, markdown.options, {}),
    renderInline: (children) => markdown.renderer.renderInline(children, markdown.options, {}),
  };
}

/** Puts the headings under one of the level `above`, without a gap: the first is one level below it. */
export function nestHeadings(tokens: Token[], above: number) {
  /** The levels as they were written, of the headings that the next one may stand under. */
  let open: number[] = [];
  let tag = "";
  tokens.forEach((token, index) => {
    if (token.type === "heading_open") {
      const level = Number(token.tag.slice(1));
      open = [...open.filter((other) => other < level), level];
      // One without words is no heading for a screen reader.
      tag = tokens[index + 1]?.content ? `h${Math.min(above + open.length, 6)}` : "p";
      if (tag === "p") open.pop();
      token.tag = tag;
    }
    if (token.type === "heading_close") token.tag = tag;
  });
}

/** What a reader sees, without markup. */
export function plainText(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.type === "inline") return plainText(token.children ?? []);
      if (token.type === "softbreak" || token.type === "hardbreak") return " ";
      return token.content;
    })
    .join("");
}

export function countWords(tokens: Token[]): number {
  // Blocks are joined with a space, so the last word of one never merges with the next.
  const text = tokens.map((token) => plainText([token])).join(" ");
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

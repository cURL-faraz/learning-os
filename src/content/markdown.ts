import MarkdownIt from "markdown-it";
import type { Problem } from "./problems";

export type Token = ReturnType<InstanceType<typeof MarkdownIt>["parse"]>[number];

export interface Markdown {
  tokens: Token[];
  /** Source lines, counted from 0 as `token.map` does. */
  lines: string[];
  problems: Problem[];
  /** HTML that is safe to insert in a page. */
  render: (tokens: Token[]) => string;
  renderInline: (children: Token[]) => string;
}

/**
 * The parser never lets raw HTML through (`html: false` shows it as text) and links only go to
 * http, https and mail addresses, so the output needs no sanitiser.
 */
export function readMarkdown(text: string, file: string): Markdown {
  const problems: Problem[] = [];
  const lines = text.split("\n");
  let range: [number, number] = [0, lines.length];
  const report = (severity: Problem["severity"], needle: string, message: string, fix: string) => {
    const found = lines.findIndex((line, index) => index >= range[0] && index < range[1] && line.includes(needle));
    const line = (found < 0 ? range[0] : found) + 1;
    // The parser may try the same link twice.
    if (problems.some((other) => other.line === line && other.message === message)) return;
    problems.push({ severity, file, line, message, fix });
  };

  const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
  // A line of dashes under text is a divider, not a second way to write a step title.
  markdown.disable("lheading");
  markdown.validateLink = (url) => {
    if (/^(https?:\/\/|mailto:)/i.test(url)) return true;
    const fix = "Use a full https:// address. A picture belongs in a los:board block.";
    report("error", url, `The link to "${url}" cannot be used here.`, fix);
    return false;
  };

  // Same work as the built-in rule, but remembers which lines are being read.
  markdown.core.ruler.at("inline", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "inline") continue;
      range = token.map ?? range;
      token.children ??= [];
      state.md.inline.parse(token.content, state.md, state.env, token.children);
      for (const child of token.children) inspectInline(child);
    }
  });

  function inspectInline(token: Token) {
    if (token.type === "image") {
      const url = String(token.attrGet("src") ?? "");
      report("error", url, "Images are not supported in lessons.", "Use a los:board or los:scene block.");
    }
    const tag = token.type === "text" ? /<(?:\/?[a-z][^<>]*>|!--)/i.exec(token.content)?.[0] : undefined;
    if (tag) {
      const fix = "Write it in Markdown, or put it in backticks if the learner should see it.";
      report("warning", tag, `HTML such as "${tag}" is shown as plain text.`, fix);
    }
    // Leaving code out of the direction of the text around it needs a direction of its own.
    if (token.type === "code_inline") token.attrSet("dir", "auto");
    if (token.type === "link_open") {
      token.attrSet("target", "_blank");
      token.attrSet("rel", "noopener noreferrer");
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
    return `<pre dir="ltr"><code${attribute}>${escapeHtml(token?.content ?? "")}</code></pre>\n`;
  };
  markdown.renderer.rules["fence"] = codeBlock;
  markdown.renderer.rules["code_block"] = codeBlock;
  markdown.renderer.rules["image"] = (tokens, index) => escapeHtml(tokens[index]?.content ?? "");

  const tokens = markdown.parse(text, {});
  return {
    tokens,
    lines,
    problems,
    render: (part) => markdown.renderer.render(part, markdown.options, {}),
    renderInline: (children) => markdown.renderer.renderInline(children, markdown.options, {}),
  };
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

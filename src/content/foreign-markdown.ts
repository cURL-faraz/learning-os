import { countWords, htmlTag, readMarkdown, type Token } from "./markdown";
import { FileProblems } from "./problems";

export interface ForeignMarkdown {
  /** Safe to insert in a page. Links, images and HTML are shown as the text they were written with. */
  html: string;
  words: number;
  hasLink: boolean;
  hasHtml: boolean;
}

const link = /[a-z\d+.-]:\/\/|\bwww\.|\b(?:mailto|javascript|data):\S|\]\s*[([]|\]:/i;

/** What is written outside of code. */
function prose(tokens: Token[]): string {
  return tokens
    .map((token) => (token.type === "inline" ? `${prose(token.children ?? [])}\n` : token.type === "text" ? token.content : token.type === "softbreak" ? "\n" : " "))
    .join("");
}

/** Reads Markdown that someone outside the vault wrote. */
export function readForeignMarkdown(text: string): ForeignMarkdown {
  const { tokens, render } = readMarkdown(text, new FileProblems(""), { hasLinks: false });
  // The page around it has its own headings.
  for (const token of tokens) if (token.type.startsWith("heading_")) token.tag = "p";
  const written = prose(tokens);
  return { html: render(tokens), words: countWords(tokens), hasLink: link.test(written), hasHtml: htmlTag.test(written) };
}

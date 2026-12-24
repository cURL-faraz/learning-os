import { codeBlock, escapeMarkdown, quoteBlock, rewriteMarkdown } from "@/content";
import type { Meaning } from "@/marks";
import type { CheatSheet } from "./sheet";

const meaningNames: Record<Meaning, string> = { "key-idea": "Key idea", example: "Example", confusing: "Confusing" };
const resultNames = { partly: "Partly", "not-yet": "Not yet" };

const oneLine = (text: string) => escapeMarkdown(text.replace(/\s+/g, " ").trim());
/** A quote or an answer in plain words. */
const lines = (text: string) => escapeMarkdown(text.trim());
const bullets = (items: readonly string[]) => items.map((item) => `- ${lines(item).replaceAll("\n", "\n  ")}`).join("\n");

/**
 * The cheat sheet as a Markdown file for Obsidian. The same sheet always gives the same text, so a file
 * only changes when the notes do. `appUrl` is the app's address, for the links to the lesson.
 */
export function cheatSheetMarkdown(sheet: CheatSheet, appUrl: string): string {
  const { lessonId, title, hasLesson, outcome, keyPoints, highlights, ownNotes, questions, openQuestions, toReview, code } = sheet;
  const address = (path: string) => new URL(path, appUrl).href;
  const lesson = `/lessons/${encodeURIComponent(lessonId)}`;
  const place = (step: number | null) =>
    step !== null ? `[Step ${step + 1}](${address(`${lesson}?step=${step + 1}`)})` : hasLesson ? "Its text has changed." : "";
  const links = [hasLesson && `[Open the lesson](${address(lesson)})`, `[Open in Learning OS](${address(`/notes/${encodeURIComponent(lessonId)}`)})`];

  const part = (name: string, blocks: readonly string[]) => (blocks.length ? [`## ${name}`, ...blocks] : []);
  const blocks = [
    `# ${oneLine(title)}`,
    "*Learning OS writes this file. What you change here is overwritten: write in `Notes/Mine/`, or in the app.*",
    links.filter(Boolean).join(" · "),
    ...(hasLesson ? [] : ["This lesson can’t be opened now. Your own part is all here."]),
    ...(outcome === null ? [] : [lines(outcome)]),
    ...part("Key points", keyPoints.length ? [bullets(keyPoints)] : []),
    ...part(
      "Highlights",
      highlights.flatMap(({ meaning, entries }) => [
        `### ${meaningNames[meaning]}`,
        ...entries.flatMap(({ quote, step }) => [quoteBlock(lines(quote)), place(step)]),
      ]),
    ),
    ...part("Own notes", ownNotes.trim() ? [rewriteMarkdown(ownNotes)] : []),
    ...part("Questions", [
      ...questions.flatMap(({ question, quote, ownAnswer, answer, step }) => [
        `### ${oneLine(question)}`,
        quote && quoteBlock(lines(quote)),
        ownAnswer === null ? "" : `**Your answer**\n\n${lines(ownAnswer)}`,
        answer ? `${ownAnswer === null ? "" : "**Answer**\n\n"}${rewriteMarkdown(answer.markdown)}` : "",
        answer?.sources.length ? `**Sources**\n\n${answer.sources.map(({ title, url }) => `- ${url ? `<${url}>` : oneLine(title)}`).join("\n")}` : "",
        place(step),
      ]),
      ...(openQuestions ? [`${openQuestions} still open.`] : []),
    ]),
    ...part(
      "Answers to review",
      toReview.flatMap(({ prompt, result, response, answer, explanation, step }) => [
        `### ${oneLine(prompt)}`,
        `**Your answer: ${resultNames[result]}**\n\n${bullets(response)}`,
        `**The answer**\n\n${bullets(answer)}`,
        lines(explanation),
        place(step),
      ]),
    ),
    ...part("Your code", code.flatMap(({ title, code, step }) => [`### ${oneLine(title)}`, codeBlock(code, "python"), place(step)])),
  ];
  return `${blocks.filter((block) => block !== "").join("\n\n")}\n`;
}

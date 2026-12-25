import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SyncStatus as Status } from "@/sync";
import { SyncStatus } from "./sync-status";

const show = (status: Status, unread: string[] = []) => {
  const html = renderToStaticMarkup(<SyncStatus status={status} unread={unread} timeZone="Europe/Paris" />);
  return { isOpen: html.includes("<details open"), text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() };
};
const writtenAt = new Date("2027-01-05T06:30:00Z");
const good = { writtenAt, isChecked: true, failure: null };

test("says in one small line when the notes were last written", () => {
  const { isOpen, text } = show({ notes: good, exchange: { failure: null, refused: [] } });
  expect(text).toMatch(/^Notes last written to Obsidian 5 Jan, 07:30 /);
  expect(isOpen).toBe(false);
});

test("without the settings it says so, and that nothing is wrong", () => {
  const { isOpen, text } = show({ notes: null, exchange: null });
  expect(text).toContain("Your notes are not in Obsidian yet They are safe in the app.");
  expect(isOpen).toBe(false);
});

test("before the first time it promises nothing that is not so", () => {
  expect(show({ notes: { writtenAt: null, isChecked: false, failure: null }, exchange: null }).text).toContain("will be in Obsidian soon");
  expect(show({ notes: { writtenAt: null, isChecked: true, failure: null }, exchange: null }).text).toContain("are up to date");
});

test("a failure says why, what is there, and that nothing is lost", () => {
  const { isOpen, text } = show({ notes: { ...good, failure: "The token has expired." }, exchange: { failure: "The token has expired.", refused: [] } });
  expect(isOpen).toBe(true);
  expect(text).toContain("Your notes could not be written to Obsidian The token has expired. The files there are from 5 Jan, 07:30. Nothing is lost");
  expect(text.split("The token has expired.")).toHaveLength(2);
  expect(show({ notes: good, exchange: { failure: "No access.", refused: [] } }).text).toContain("The exchange could not be updated");
});

test("answers and files that were left out are named, as text", () => {
  const { text } = show({ notes: good, exchange: { failure: null, refused: [{ file: "questions/<b>.yaml", reason: "It is not valid YAML" }] } }, ["Notes/Mine/a.md"]);
  expect(text).toContain("07:30, 1 answer could not be used, 1 file could not be read");
  expect(text).toContain("questions/&lt;b&gt;.yaml It is not valid YAML.");
  expect(text).toContain("Notes/Mine/a.md");
});

test("quizzes that were left out are counted by their own name", () => {
  const refused = [{ file: "questions/a.yaml", reason: "A" }, { file: "quizzes/b.yaml", reason: "B" }, { file: "quizzes/c.yaml", reason: "C" }];
  const { text } = show({ notes: good, exchange: { failure: null, refused } });
  expect(text).toContain("1 answer could not be used, 2 quizzes could not be used");
  expect(text).toContain("quizzes/b.yaml B.");
});

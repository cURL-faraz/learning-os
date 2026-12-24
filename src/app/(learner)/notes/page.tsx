import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { getCheatSheets, textsOf, type CheatSheet } from "@/notes";
import { PrimaryLink } from "@/ui";
import { count } from "@/words";
import { readLessonsIfPossible } from "../learning-state";
import { NotesList } from "./notes-list";

export const metadata: Metadata = { title: "Notes" };

/** Every cheat sheet, with all its text, so that the search needs no server. */
export default async function NotesPage() {
  const { id } = await requireLearner();
  const sheets = await getCheatSheets(id, readLessonsIfPossible);
  return (
    <div className="mx-auto max-w-[42rem]">
      <h1>Notes</h1>
      <p className="text-muted mt-4 text-xl leading-normal">
        {sheets.length ? "One cheat sheet for each lesson you started." : "Start a lesson, and its cheat sheet is here."}
      </p>
      {sheets.length ? (
        <NotesList sheets={sheets.map((sheet) => ({ lessonId: sheet.lessonId, title: sheet.title, tally: tallyOf(sheet), texts: textsOf(sheet) }))} />
      ) : (
        <div className="mt-8"><PrimaryLink href="/">Go to Today</PrimaryLink></div>
      )}
    </div>
  );
}

function tallyOf({ highlights, questions, code, ownNotes, hasLesson }: CheatSheet): string {
  const marked = highlights.reduce((sum, { entries }) => sum + entries.length, 0);
  return [
    marked > 0 && count(marked, "highlight"),
    ownNotes.trim() !== "" && "own notes",
    questions.length > 0 && count(questions.length, "question"),
    code.length > 0 && "code",
    !hasLesson && "the lesson can’t be opened now",
  ].filter(Boolean).join(", ");
}

import type { Metadata } from "next";
import Link from "next/link";
import { requireLearner } from "@/auth";
import { getCheatSheets, getOwnFiles, textOfFile, textsOf, type CheatSheet } from "@/notes";
import { getEarlierQuizzes } from "@/quiz";
import { getSyncStatus } from "@/sync";
import { PrimaryLink } from "@/ui";
import { count } from "@/words";
import { readLessonsIfPossible } from "../learning-state";
import { getTimeZone } from "../today";
import { NotesList } from "./notes-list";
import { SyncStatus } from "./sync-status";

export const metadata: Metadata = { title: "Notes" };

/** Every cheat sheet and every own file, with all its text, so that the search needs no server. */
export default async function NotesPage() {
  const { id } = await requireLearner();
  const sheets = await getCheatSheets(id, readLessonsIfPossible);
  const { files, unread } = await getOwnFiles();
  const all = [
    ...sheets.map((sheet) => ({ href: `/notes/${sheet.lessonId}`, title: sheet.title, tally: tallyOf(sheet), texts: textsOf(sheet) })),
    ...files.map((file) => ({ href: `/notes/mine/${file.path.split("/").map(encodeURIComponent).join("/")}`, title: file.title, tally: `From ${file.folder}`, texts: [textOfFile(file)], isFile: true })),
  ];
  return (
    <div className="mx-auto max-w-[42rem]">
      <h1>Notes</h1>
      <p className="text-muted mt-4 text-xl leading-normal">
        {sheets.length ? files.length ? "Your cheat sheets, and what you wrote in Obsidian." : "One cheat sheet for each lesson you started." : "Start a lesson, and its cheat sheet is here."}
      </p>
      {all.length ? (
        <NotesList sheets={all} />
      ) : (
        <div className="mt-8"><PrimaryLink href="/">Go to Today</PrimaryLink></div>
      )}
      {(await getEarlierQuizzes(id)).length > 0 && (
        <p className="border-line mt-12 border-t pt-4">
          <Link href="/quiz/earlier" className="inline-flex min-h-11 items-center underline underline-offset-4">Earlier quizzes and their solutions</Link>
        </p>
      )}
      <SyncStatus status={await getSyncStatus(id)} unread={unread} timeZone={await getTimeZone()} />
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

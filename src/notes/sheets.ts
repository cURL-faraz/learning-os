import type { Lesson } from "@/content";
import { getAllMarks } from "@/marks";
import { getAnswers, getPassingCode, getProgress } from "@/progress";
import { getAllQuestions } from "@/questions";
import { getQuizQuestions } from "@/quiz";
import { cheatSheetMarkdown } from "./markdown";
import { getAllOwnNotes } from "./own-notes";
import { makeCheatSheet, type CheatSheet } from "./sheet";

/** Gives those that can be read, by id. When it throws, there are no sheets. */
export type ReadLessons = (ids: string[]) => Promise<ReadonlyMap<string, Lesson>>;

/** The cheat sheets of every lesson the learner started, or left something in. The one they worked on last comes first. */
export async function getCheatSheets(learnerId: string, readLessons: ReadLessons): Promise<CheatSheet[]> {
  const lessons = new Map<string, Lesson>();
  const asked = new Set<string>();
  const read = async (ids: Iterable<string>) => {
    const missing = [...new Set(ids)].filter((id) => !asked.has(id));
    for (const id of missing) asked.add(id);
    if (missing.length) for (const [id, lesson] of await readLessons(missing)) lessons.set(id, lesson);
    return lessons;
  };
  const started = await getProgress(learnerId, []);
  const marks = await getAllMarks(learnerId, read);
  const questions = Map.groupBy(await getAllQuestions(learnerId, read), ({ lessonId }) => lessonId);
  const ownNotes = await getAllOwnNotes(learnerId);
  const code = Map.groupBy(await getPassingCode(learnerId), ({ lessonId }) => lessonId);
  const quizQuestions = Map.groupBy((await getQuizQuestions(learnerId)).filter(({ progress }) => progress.isToReview), ({ lessonId }) => lessonId);
  const withNotes = [...ownNotes].flatMap(([id, text]) => (text.trim() ? id : []));
  const ids = [...new Set([...started.keys(), ...marks.keys(), ...questions.keys(), ...withNotes, ...code.keys(), ...quizQuestions.keys()])];
  await read(ids);
  const answers = await getAnswers(learnerId, lessons.values());
  const touchedAt = (id: string) => started.get(id)?.touchedAt.getTime() ?? 0;
  return ids
    .sort((a, b) => touchedAt(b) - touchedAt(a) || (a < b ? -1 : 1))
    .map((lessonId) =>
      makeCheatSheet({
        lessonId,
        lesson: lessons.get(lessonId) ?? null,
        marks: marks.get(lessonId) ?? [],
        questions: questions.get(lessonId) ?? [],
        answers,
        quizQuestions: quizQuestions.get(lessonId) ?? [],
        code: code.get(lessonId) ?? [],
        ownNotes: ownNotes.get(lessonId) ?? "",
      }),
    );
}

/** One of them, or null when the learner has nothing from this lesson yet. Reads no other lesson. */
export async function getCheatSheet(learnerId: string, lessonId: string, readLessons: ReadLessons): Promise<CheatSheet | null> {
  const sheets = await getCheatSheets(learnerId, async (ids) => (ids.includes(lessonId) ? readLessons([lessonId]) : new Map<string, Lesson>()));
  return sheets.find((sheet) => sheet.lessonId === lessonId) ?? null;
}

/** Every cheat sheet as a file for `Notes/Auto/`. The name is the lesson's id, so a new title does not make a second file. */
export async function getNoteFiles(learnerId: string, readLessons: ReadLessons, appUrl: string): Promise<{ name: string; text: string }[]> {
  const sheets = await getCheatSheets(learnerId, readLessons);
  // Nothing that is not an id gets into a path.
  return sheets.filter(({ lessonId }) => /^[a-z\d]+(-[a-z\d]+)*$/.test(lessonId)).map((sheet) => ({ name: `${sheet.lessonId}.md`, text: cheatSheetMarkdown(sheet, appUrl) }));
}

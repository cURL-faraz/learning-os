import type { Exercise, Lesson, Question } from "@/content";
import type { Mark, Meaning } from "@/marks";
import type { QuestionProgress } from "@/progress";
import type { ParkedQuestion } from "@/questions";

/** What is known about one lesson. The lesson is null when it left the vault or its file is broken. */
export interface SheetInput {
  lessonId: string;
  lesson: Lesson | null;
  marks: readonly Mark[];
  questions: readonly ParkedQuestion[];
  /** By question id. */
  answers: ReadonlyMap<string, QuestionProgress>;
  /** Asked about this lesson in quizzes. */
  quizQuestions: readonly { question: Question; progress: QuestionProgress }[];
  code: readonly { exerciseId: string; code: string }[];
  ownNotes: string;
}

/** Something with a place in the lesson: its step counted from 0, or null when that is gone. The id is its place on the page. */
interface Entry {
  id: string;
  step: number | null;
}
export interface HighlightEntry extends Entry {
  quote: string;
}
export type QuestionEntry = Entry & Pick<ParkedQuestion, "question" | "quote" | "ownAnswer" | "answer">;
export interface ReviewEntry extends Entry {
  /** Then it has no place in the lesson. */
  isFromQuiz: boolean;
  prompt: string;
  result: "partly" | "not-yet";
  /** What the learner chose or wrote. */
  response: string[];
  /** The right options, or the model answer. */
  answer: string[];
  explanation: string;
}
export interface CodeEntry extends Entry {
  title: string;
  code: string;
}

/** Everything worth keeping from one lesson. A part with nothing in it is empty. */
export interface CheatSheet {
  lessonId: string;
  title: string;
  hasLesson: boolean;
  outcome: string | null;
  keyPoints: string[];
  highlights: { meaning: Meaning; entries: HighlightEntry[] }[];
  ownNotes: string;
  /** Those with an answer. */
  questions: QuestionEntry[];
  /** How many still wait for an answer. */
  openQuestions: number;
  toReview: ReviewEntry[];
  code: CodeEntry[];
}

const meanings: readonly Meaning[] = ["key-idea", "example", "confusing"];
/** In the order of the lesson. Those without a place come last, and where two are equal their order stays. */
function inOrder<T>(entries: readonly T[], placeOf: (entry: T) => { step: number | null; from: number }): T[] {
  return entries
    .map((entry) => ({ entry, ...placeOf(entry) }))
    .sort((a, b) => (a.step === b.step ? a.from - b.from : (a.step ?? Infinity) - (b.step ?? Infinity)))
    .map(({ entry }) => entry);
}

/**
 * Puts the cheat sheet together. It shows an answer only of a question that was answered, and no
 * solution at all: only code that the learner wrote and that passed.
 */
export function makeCheatSheet({ lessonId, lesson, marks, questions, answers, quizQuestions, code, ownNotes }: SheetInput): CheatSheet {
  const parts = (lesson?.steps ?? []).flatMap(({ core }, step) => core.map((part) => ({ part, step })));
  const exercises = new Map<string, { exercise: Exercise; step: number; from: number }>();
  const asked: { question: Question; step: number }[] = [];
  for (const { part, step } of parts) {
    if (part.kind === "exercise") exercises.set(part.exercise.id, { exercise: part.exercise, step, from: exercises.size });
    if (part.kind === "question") asked.push({ question: part.question, step });
  }
  const answered = questions.filter(({ ownAnswer, answer }) => ownAnswer !== null || answer !== null);
  return {
    lessonId,
    title: lesson?.title ?? lessonId,
    hasLesson: lesson !== null,
    outcome: lesson?.outcome ?? null,
    keyPoints: lesson?.keyPoints ?? [],
    highlights: meanings.flatMap((meaning) => {
      const entries = inOrder(marks, ({ place }) => ({ step: place?.step ?? null, from: place?.from ?? 0 })).flatMap((mark): HighlightEntry[] =>
        mark.kind === "highlight" && mark.meaning === meaning ? [{ id: `highlight-${mark.id}`, quote: mark.quote, step: mark.place?.step ?? null }] : [],
      );
      return entries.length ? [{ meaning, entries }] : [];
    }),
    ownNotes,
    // One about the whole step comes first in it.
    questions: inOrder(answered, ({ step, range }) => ({ step, from: range?.from ?? -1 }))
      .map(({ id, step, question, quote, ownAnswer, answer }) => ({ id: `question-${id}`, step, question, quote, ownAnswer, answer })),
    openQuestions: questions.length - answered.length,
    toReview: [
      ...asked.map(({ question, step }) => ({ question, step, given: answers.get(question.id)?.answer })),
      ...quizQuestions.map(({ question, progress }) => ({ question, step: null, given: progress.answer })),
    ].flatMap(({ question, step, given }): ReviewEntry[] => {
      if (!given || given.result === "got-it") return [];
      const { id, prompt, answer, explanation } = question;
      return [{ id: `answer-${id}`, step, isFromQuiz: step === null, prompt, result: given.result, response: given.response, answer: [answer].flat(), explanation }];
    }),
    code: inOrder(code, ({ exerciseId }) => exercises.get(exerciseId) ?? { step: null, from: 0 }).map(({ exerciseId, code }) => {
      const known = exercises.get(exerciseId);
      return { id: `code-${exerciseId}`, step: known?.step ?? null, title: known?.exercise.title ?? exerciseId, code };
    }),
  };
}

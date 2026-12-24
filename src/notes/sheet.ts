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
const byStep = (a: Entry, b: Entry) => (a.step ?? Infinity) - (b.step ?? Infinity) || 0;

/**
 * Puts the cheat sheet together. It shows an answer only of a question that was answered, and no
 * solution at all: only code that the learner wrote and that passed.
 */
export function makeCheatSheet({ lessonId, lesson, marks, questions, answers, code, ownNotes }: SheetInput): CheatSheet {
  const parts = (lesson?.steps ?? []).flatMap(({ core }, step) => core.map((part) => ({ part, step })));
  const exercises = new Map<string, { exercise: Exercise; step: number }>();
  const asked: { question: Question; step: number }[] = [];
  for (const { part, step } of parts) {
    if (part.kind === "exercise") exercises.set(part.exercise.id, { exercise: part.exercise, step });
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
      const entries = marks.flatMap((mark): HighlightEntry[] =>
        mark.kind === "highlight" && mark.meaning === meaning ? [{ id: `highlight-${mark.id}`, quote: mark.quote, step: mark.place?.step ?? null }] : [],
      );
      return entries.length ? [{ meaning, entries }] : [];
    }),
    ownNotes,
    questions: answered
      .map(({ id, step, question, quote, ownAnswer, answer }) => ({ id: `question-${id}`, step, question, quote, ownAnswer, answer }))
      .sort(byStep),
    openQuestions: questions.length - answered.length,
    toReview: asked.flatMap(({ question, step }): ReviewEntry[] => {
      const given = answers.get(question.id)?.answer;
      if (!given || given.result === "got-it") return [];
      const { id, prompt, answer, explanation } = question;
      return [{ id: `answer-${id}`, step, prompt, result: given.result, response: given.response, answer: [answer].flat(), explanation }];
    }),
    code: code
      .map(({ exerciseId, code }) => {
        const known = exercises.get(exerciseId);
        return { id: `code-${exerciseId}`, step: known?.step ?? null, title: known?.exercise.title ?? exerciseId, code };
      })
      .sort(byStep),
  };
}

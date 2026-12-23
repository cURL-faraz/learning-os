import { readBoard, type BoardResult } from "@/boards";
import {
  ContentError,
  getBoard,
  type Exercise,
  type Lesson,
  type Part,
  type Question,
  type Scene,
  type Step,
} from "@/content";
import type { Answer, LessonProgress } from "@/progress";

/** What the learner may see once a question was answered. */
export interface Feedback {
  result: Answer["result"];
  /** The right options, or the model answer. */
  answer: string[];
  explanation: string;
}

/** A question as the browser gets it: without its answer, unless it was answered before. */
export interface QuestionView {
  id: string;
  kind: Question["kind"];
  prompt: string;
  options: string[];
  earlier: { response: string[]; feedback: Feedback } | null;
}

export type PartView =
  | { kind: "text"; html: string }
  | { kind: "board"; result: BoardResult }
  | { kind: "scene"; scene: Scene }
  | { kind: "exercise"; exercise: Exercise }
  | { kind: "question"; question: QuestionView };

export interface StepView extends Omit<Step, "core"> {
  core: PartView[];
}

export interface LessonView extends Pick<Lesson, "id" | "title" | "timeBox" | "outcome"> {
  steps: StepView[];
}

/** What stands between the learner and a done lesson, as far as exercises go. */
export interface Standing {
  isDone: boolean;
  /** Ids of the exercises without a passing attempt or an opened solution. */
  exercisesLeft: string[];
}

export function standingOf({ status, exercises }: LessonProgress): Standing {
  const left = [...exercises].filter(([, { passed, solutionOpened }]) => !passed && !solutionOpened);
  return { isDone: status === "done", exercisesLeft: left.map(([id]) => id) };
}

export function feedbackOn({ answer, explanation }: Question, result: Answer["result"]): Feedback {
  return { result, answer: Array.isArray(answer) ? answer : [answer], explanation };
}

export async function viewLesson(lesson: Lesson, answers: LessonProgress["answers"]): Promise<LessonView> {
  const { id, title, timeBox, outcome } = lesson;
  const steps = await Promise.all(
    lesson.steps.map(async (step) => ({
      ...step,
      core: await Promise.all(step.core.map((part) => viewPart(part, answers))),
    })),
  );
  return { id, title, timeBox, outcome, steps };
}

async function viewPart(part: Part, answers: LessonProgress["answers"]): Promise<PartView> {
  if (part.kind === "board") return { kind: "board", result: await openBoard(part.board.id) };
  if (part.kind !== "question") return part;
  const { question } = part;
  const answer = answers.get(question.id);
  return {
    kind: "question",
    question: {
      id: question.id,
      kind: question.kind,
      prompt: question.prompt,
      options: question.kind === "short" ? [] : question.options,
      earlier: answer ? { response: answer.response, feedback: feedbackOn(question, answer.result) } : null,
    },
  };
}

/** A board with a problem gives its reason, so the rest of the lesson still opens. */
async function openBoard(id: string): Promise<BoardResult> {
  try {
    const board = await getBoard(id);
    return board ? readBoard(board.light) : { ok: false, reason: `The vault has no board "${id}".` };
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    return { ok: false, reason: `The files of the board "${id}" need a fix.` };
  }
}

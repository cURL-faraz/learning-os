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
import { isExerciseToReview, isQuestionToReview, type Answer, type LessonProgress } from "@/progress";
import type { Standing } from "./standing";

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

export function standingOf(lesson: Lesson, { status, isEndSeen, exercises, answers }: LessonProgress): Standing {
  const standing: Standing = { isDone: status === "done", isEndSeen, exercises: {}, questions: {} };
  for (const [id, exercise] of exercises) {
    const state = exercise.passed ? "passed" : exercise.skipped ? "skipped" : "left";
    standing.exercises[id] = { state, isToReview: isExerciseToReview(exercise) };
  }
  for (const part of lesson.steps.flatMap(({ core }) => core)) {
    if (part.kind !== "question") continue;
    const answer = answers.get(part.question.id);
    standing.questions[part.question.id] = { result: answer?.result ?? null, isToReview: isQuestionToReview(answer) };
  }
  return standing;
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
  return { kind: "question", question: viewQuestion(part.question, answers.get(part.question.id)) };
}

/** Without an earlier answer, nothing in it tells the right one. */
export function viewQuestion(question: Question, answer?: Answer): QuestionView {
  return {
    id: question.id,
    kind: question.kind,
    prompt: question.prompt,
    options: question.kind === "short" ? [] : question.options,
    earlier: answer ? { response: answer.response, feedback: feedbackOn(question, answer.result) } : null,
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

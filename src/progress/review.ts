import type { Exercise, Lesson, Question } from "@/content";
import { getDb } from "@/db";
import type { Answer } from "./answers";
import { readWork, type ExerciseProgress } from "./lessons";

/** One question or exercise to come back to. Without the earlier answer: it is answered from memory. */
export type ReviewItem = { lesson: Lesson; /** Counted from 0. */ step: number } & (
  | { kind: "question"; question: Question }
  | { kind: "exercise"; exercise: Exercise; wasSkipped: boolean }
);

/** Until it is answered again with "Got it". */
export const isQuestionToReview = (answer: Answer | undefined): boolean =>
  answer !== undefined && answer.result !== "got-it";

/** Until it passes. */
export const isExerciseToReview = ({ passed, skipped, solutionOpened }: ExerciseProgress): boolean =>
  !passed && (skipped || solutionOpened);

/** Everything to review in these lessons, in their order. Worked out from what the learner did, and stored nowhere. */
export async function getReview(learnerId: string, lessons: readonly Lesson[]): Promise<ReviewItem[]> {
  const { exercises, answers } = await readWork(await getDb(), learnerId, [...lessons]);
  return lessons.flatMap((lesson) =>
    lesson.steps.flatMap(({ core }, step) =>
      core.flatMap((part): ReviewItem[] => {
        if (part.kind === "question") {
          const { question } = part;
          return isQuestionToReview(answers.get(question.id)) ? [{ kind: "question", lesson, step, question }] : [];
        }
        if (part.kind !== "exercise") return [];
        const { exercise } = part;
        const progress = exercises.get(exercise.id);
        if (!progress || !isExerciseToReview(progress)) return [];
        return [{ kind: "exercise", lesson, step, exercise, wasSkipped: progress.skipped }];
      }),
    ),
  );
}

import type { Exercise, Lesson, Question } from "@/content";
import { getDb } from "@/db";
import { readWork } from "./lessons";

/** One question or exercise to come back to. Without the earlier answer: it is answered from memory. */
export type ReviewItem = { lesson: Lesson; /** Counted from 0. */ step: number } & (
  | { kind: "question"; question: Question }
  | { kind: "exercise"; exercise: Exercise; wasSkipped: boolean }
);

/** Everything to review in these lessons, in their order. Worked out from what the learner did, and stored nowhere. */
export async function getReview(learnerId: string, lessons: readonly Lesson[]): Promise<ReviewItem[]> {
  const { exercises, questions } = await readWork(await getDb(), learnerId, [...lessons]);
  return lessons.flatMap((lesson) =>
    lesson.steps.flatMap(({ core }, step) =>
      core.flatMap((part): ReviewItem[] => {
        if (part.kind === "question") {
          const { question } = part;
          return questions.get(question.id)?.isToReview ? [{ kind: "question", lesson, step, question }] : [];
        }
        if (part.kind !== "exercise") return [];
        const { exercise } = part;
        const progress = exercises.get(exercise.id);
        if (!progress?.isToReview) return [];
        return [{ kind: "exercise", lesson, step, exercise, wasSkipped: progress.state === "skipped" }];
      }),
    ),
  );
}

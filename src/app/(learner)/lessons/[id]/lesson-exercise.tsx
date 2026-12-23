"use client";

import type { Exercise } from "@/content";

export interface ExerciseProps {
  exercise: Exercise;
  /** After each run of the tests. */
  onAttempt: (attempt: { passed: boolean; durationMs: number }) => void;
  /** The first time the solution is opened. */
  onSolutionOpened: () => void;
}

/** A stand-in with the props of ticket 7's ExercisePanel, which replaces what is inside. */
export function LessonExercise({ exercise }: ExerciseProps) {
  return (
    <section aria-label={`Exercise: ${exercise.title}`} className="bg-surface border-line rounded-xl border p-6 sm:p-8">
      <h3 className="text-xl font-semibold">{exercise.title}</h3>
      <p dir="auto" className="mt-3 break-words whitespace-pre-line">{exercise.prompt.trim()}</p>
      <p className="text-muted mt-5">The code editor is not built yet. You can go on and come back to this.</p>
    </section>
  );
}

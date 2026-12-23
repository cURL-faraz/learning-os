import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { getEnv } from "@/env";
import { ExampleExercise } from "./example-exercise";
import { exercises } from "./exercises";

export const metadata: Metadata = { title: "Example exercise" };

/** Shows a synthetic exercise to the browser tests. Off unless SHOW_EXAMPLES is "yes". */
export default async function ExampleExercisePage({ params }: { params: Promise<{ id: string }> }) {
  await requireLearner();
  const { id } = await params;
  const exercise = exercises.find((candidate) => candidate.id === id);
  if (!getEnv().SHOW_EXAMPLES || !exercise) notFound();
  return (
    <>
      <h1 className="sr-only">Example exercise</h1>
      <ExampleExercise exercise={exercise} />
    </>
  );
}

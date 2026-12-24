import { and, desc, eq } from "drizzle-orm";
import { resultsSchema, type AttemptList } from "@/attempts";
import type { Lesson } from "@/content";
import { exerciseAttempt, getDb } from "@/db";
import { requireExercise } from "./lessons";

const SHOWN = 50;

export async function getAttempts(learnerId: string, lesson: Lesson, exerciseId: string): Promise<AttemptList> {
  requireExercise(lesson, exerciseId);
  const { id, passed, code, results, attemptedAt } = exerciseAttempt;
  const rows = await (await getDb())
    .select({ id, passed, code, results, attemptedAt })
    .from(exerciseAttempt)
    .where(and(eq(exerciseAttempt.learnerId, learnerId), eq(exerciseAttempt.exerciseId, exerciseId)))
    .orderBy(desc(attemptedAt), desc(id))
    .limit(SHOWN + 1);
  return {
    attempts: rows.slice(0, SHOWN).map((row) => ({ ...row, results: row.results === null ? null : (resultsSchema.safeParse(row.results).data ?? ("unreadable" as const)) })),
    hasMore: rows.length > SHOWN,
  };
}

import { and, desc, eq, isNotNull } from "drizzle-orm";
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

/** The learner's latest code that passed, for every exercise they passed. Attempts from before code was saved have none. */
export async function getPassingCode(learnerId: string): Promise<{ lessonId: string; exerciseId: string; code: string }[]> {
  const { lessonId, exerciseId, code, attemptedAt } = exerciseAttempt;
  const rows = await (await getDb())
    .selectDistinctOn([exerciseId], { lessonId, exerciseId, code })
    .from(exerciseAttempt)
    .where(and(eq(exerciseAttempt.learnerId, learnerId), eq(exerciseAttempt.passed, true), isNotNull(code)))
    .orderBy(exerciseId, desc(attemptedAt), desc(exerciseAttempt.id));
  return rows.flatMap(({ code, ...rest }) => (code === null ? [] : { ...rest, code }));
}

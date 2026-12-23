import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Exercise, Lesson, Question } from "@/content";
import { exerciseAttempt, getDb, lessonProgress, openedSolution, questionAnswer, type Db } from "@/db";
import { stepOf, trailTo } from "./place";

export type LessonStatus = "new" | "started" | "done";

export interface ExerciseProgress {
  passed: boolean;
  /** Opened before passing. These come back in review later. */
  solutionOpened: boolean;
}

export interface Answer {
  /** The chosen options, or the one text that was written. */
  response: string[];
  result: "got-it" | "partly" | "not-yet";
}

export interface LessonProgress {
  status: LessonStatus;
  /** Where to open the lesson, counted from 0. A done lesson left at its end opens at the beginning. */
  step: number;
  /** Every exercise of the lesson. */
  exercises: ReadonlyMap<string, ExerciseProgress>;
  /** The latest answer to each question that has one. */
  answers: ReadonlyMap<string, Answer>;
}

/** One started or done lesson. `stepOf` finds the place in the lesson as it is now. */
export interface LessonRecord {
  status: Exclude<LessonStatus, "new">;
  trail: readonly string[];
  touchedAt: Date;
}

type Tx = Pick<Db, "select" | "selectDistinctOn" | "insert" | "update">;

/** Every lesson the learner started or finished, by id. Lessons that are not here are new. */
export async function getProgress(learnerId: string): Promise<ReadonlyMap<string, LessonRecord>> {
  const db = await getDb();
  const { lessonId, trail, touchedAt, doneAt } = lessonProgress;
  const rows = await db
    .select({ lessonId, trail, touchedAt, doneAt })
    .from(lessonProgress)
    .where(eq(lessonProgress.learnerId, learnerId));
  return new Map(
    rows.map((row) => [
      row.lessonId,
      { status: row.doneAt ? "done" : "started", trail: row.trail, touchedAt: row.touchedAt },
    ]),
  );
}

export async function getLessonProgress(learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  return read(await getDb(), learnerId, lesson);
}

/** The learner is now at this step, counted from 0. The first one makes the lesson started. */
export async function recordStep(learnerId: string, lesson: Lesson, step: number): Promise<LessonProgress> {
  if (!lesson.steps[step]) throw new RangeError(`The lesson "${lesson.id}" has no step ${step}.`);
  return record(learnerId, lesson, async (tx) => {
    const isEnd = step === lesson.steps.length - 1;
    await tx
      .update(lessonProgress)
      .set({
        trail: trailTo(lesson, step),
        ...(isEnd && { reachedEndAt: sql`coalesce(${lessonProgress.reachedEndAt}, now())` }),
      })
      .where(rowOf(learnerId, lesson));
  });
}

/** One run of an exercise's tests. */
export async function recordAttempt(
  learnerId: string,
  lesson: Lesson,
  exerciseId: string,
  { passed, durationMs }: { passed: boolean; durationMs: number },
): Promise<LessonProgress> {
  requireExercise(lesson, exerciseId);
  return record(learnerId, lesson, async (tx) => {
    const row = { learnerId, lessonId: lesson.id, exerciseId, passed, durationMs: Math.round(durationMs) };
    await tx.insert(exerciseAttempt).values(row);
  });
}

export async function recordSolutionOpened(
  learnerId: string,
  lesson: Lesson,
  exerciseId: string,
): Promise<LessonProgress> {
  requireExercise(lesson, exerciseId);
  return record(learnerId, lesson, async (tx) => {
    const passed = await passedAmong(tx, learnerId, [exerciseId]);
    await tx
      .insert(openedSolution)
      .values({ learnerId, exerciseId, lessonId: lesson.id, beforePassing: !passed.has(exerciseId) })
      .onConflictDoNothing();
  });
}

/**
 * Saves an answer and says how it went. Chosen options are compared with the answer; for a short
 * question the learner compares it themselves and passes a `selfRating`.
 */
export async function recordAnswer(
  learnerId: string,
  lesson: Lesson,
  { questionId, response, selfRating }: { questionId: string; response: string[]; selfRating?: Answer["result"] },
): Promise<Answer["result"]> {
  const question = questionsOf(lesson).find(({ id }) => id === questionId);
  if (!question) throw new RangeError(`The lesson "${lesson.id}" has no question "${questionId}".`);
  const result = judge(question, response, selfRating);
  await record(learnerId, lesson, async (tx) => {
    await tx.insert(questionAnswer).values({ learnerId, lessonId: lesson.id, questionId, response, result });
  });
  return result;
}

function judge(question: Question, response: string[], selfRating?: Answer["result"]): Answer["result"] {
  if (question.kind === "short") {
    if (!selfRating) throw new TypeError("A short answer needs the learner's own rating.");
    return selfRating;
  }
  const right = new Set(question.kind === "single" ? [question.answer] : question.answer);
  const chosen = new Set(response);
  const isRight = right.size === chosen.size && [...right].every((option) => chosen.has(option));
  return isRight ? "got-it" : "not-yet";
}

const rowOf = (learnerId: string, { id }: Lesson) =>
  and(eq(lessonProgress.learnerId, learnerId), eq(lessonProgress.lessonId, id));

/**
 * Saves one event and decides if the lesson is done with it. Touching the lesson's row first makes
 * events of one lesson wait for each other, so two at once cannot both miss that it is done.
 */
async function record(learnerId: string, lesson: Lesson, save: (tx: Tx) => Promise<void>): Promise<LessonProgress> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx
      .insert(lessonProgress)
      .values({ learnerId, lessonId: lesson.id, trail: trailTo(lesson, 0) })
      .onConflictDoUpdate({
        target: [lessonProgress.learnerId, lessonProgress.lessonId],
        set: { touchedAt: sql`now()` },
      });
    await save(tx);
    const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
    const exercises = await readExercises(tx, learnerId, lesson);
    const isDone = [...exercises.values()].every(({ passed, solutionOpened }) => passed || solutionOpened);
    if (row?.reachedEndAt && !row.doneAt && isDone) {
      await tx.update(lessonProgress).set({ doneAt: sql`now()` }).where(rowOf(learnerId, lesson));
    }
    return read(tx, learnerId, lesson);
  });
}

async function read(tx: Tx, learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
  const exercises = await readExercises(tx, learnerId, lesson);
  const answers = await readAnswers(tx, learnerId, lesson);
  if (!row) return { status: "new", step: 0, exercises, answers };
  const step = stepOf(lesson, row);
  const isOver = row.doneAt !== null && step === lesson.steps.length - 1;
  return { status: row.doneAt ? "done" : "started", step: isOver ? 0 : step, exercises, answers };
}

async function readExercises(tx: Tx, learnerId: string, lesson: Lesson) {
  const ids = exercisesOf(lesson).map(({ id }) => id);
  if (!ids.length) return new Map<string, ExerciseProgress>();
  const passed = await passedAmong(tx, learnerId, ids);
  const rows = await tx
    .select({ exerciseId: openedSolution.exerciseId })
    .from(openedSolution)
    .where(
      and(
        eq(openedSolution.learnerId, learnerId),
        inArray(openedSolution.exerciseId, ids),
        eq(openedSolution.beforePassing, true),
      ),
    );
  const opened = new Set(rows.map(({ exerciseId }) => exerciseId));
  return new Map<string, ExerciseProgress>(
    ids.map((id) => [id, { passed: passed.has(id), solutionOpened: opened.has(id) }]),
  );
}

async function passedAmong(tx: Tx, learnerId: string, ids: string[]): Promise<Set<string>> {
  const rows = await tx
    .selectDistinctOn([exerciseAttempt.exerciseId], { exerciseId: exerciseAttempt.exerciseId })
    .from(exerciseAttempt)
    .where(
      and(
        eq(exerciseAttempt.learnerId, learnerId),
        inArray(exerciseAttempt.exerciseId, ids),
        eq(exerciseAttempt.passed, true),
      ),
    );
  return new Set(rows.map(({ exerciseId }) => exerciseId));
}

async function readAnswers(tx: Tx, learnerId: string, lesson: Lesson): Promise<Map<string, Answer>> {
  const ids = questionsOf(lesson).map(({ id }) => id);
  if (!ids.length) return new Map();
  const { questionId, response, result, answeredAt } = questionAnswer;
  const rows = await tx
    .selectDistinctOn([questionId], { questionId, response, result })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), inArray(questionId, ids)))
    .orderBy(questionId, desc(answeredAt));
  return new Map(rows.map((row) => [row.questionId, { response: row.response, result: row.result }]));
}

const partsOf = (lesson: Lesson) => lesson.steps.flatMap(({ core }) => core);

function exercisesOf(lesson: Lesson): Exercise[] {
  return partsOf(lesson).flatMap((part) => (part.kind === "exercise" ? part.exercise : []));
}

function questionsOf(lesson: Lesson): Question[] {
  return partsOf(lesson).flatMap((part) => (part.kind === "question" ? part.question : []));
}

function requireExercise(lesson: Lesson, id: string): void {
  if (exercisesOf(lesson).some((exercise) => exercise.id === id)) return;
  throw new RangeError(`The lesson "${lesson.id}" has no exercise "${id}".`);
}

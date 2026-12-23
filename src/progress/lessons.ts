import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Exercise, Lesson, Question } from "@/content";
import { exerciseAttempt, getDb, lessonProgress, openedSolution, questionAnswer, type Db } from "@/db";
import { judge, LessonChangedError, readResponse, type Answer } from "./answers";
import { goTo, hasReachedEnd, placeIn, trailTo, type Place, type ShownStep } from "./place";

export type LessonStatus = "new" | "started" | "done";

export interface ExerciseProgress {
  passed: boolean;
  /** Opened before passing. These come back in review later. */
  solutionOpened: boolean;
}

export interface LessonProgress extends Place {
  status: LessonStatus;
  /** Every exercise of the lesson. */
  exercises: ReadonlyMap<string, ExerciseProgress>;
  /** The latest answer to each question, when it still fits the question. */
  answers: ReadonlyMap<string, Answer>;
}

/** One started or done lesson. */
export interface LessonRecord extends Place {
  status: Exclude<LessonStatus, "new">;
  touchedAt: Date;
}

type Tx = Pick<Db, "select" | "selectDistinctOn" | "insert" | "update">;
type Exercises = ReadonlyMap<string, ExerciseProgress>;

const statusOf = ({ doneAt }: { doneAt: Date | null }) => (doneAt ? "done" : "started");
/** An exercise no longer holds its lesson back once it passed or its solution was opened. */
export const isFinished = ({ passed, solutionOpened }: ExerciseProgress) => passed || solutionOpened;
const isFinishedIn = (exercises: Exercises) => (id: string) => {
  const exercise = exercises.get(id);
  return exercise !== undefined && isFinished(exercise);
};

/**
 * Every lesson the learner started or finished, by id, with the place in the lesson as it is now.
 * Lessons that are not here are new. One that was not passed in keeps its status, at step 0.
 */
export async function getProgress(
  learnerId: string,
  lessons: Iterable<Lesson>,
): Promise<ReadonlyMap<string, LessonRecord>> {
  const db = await getDb();
  const byId = new Map([...lessons].map((lesson) => [lesson.id, lesson]));
  const rows = await db.select().from(lessonProgress).where(eq(lessonProgress.learnerId, learnerId));
  const isFinishedNow = isFinishedIn(await readExercises(db, learnerId, [...byId.values()]));
  return new Map(
    rows.map((row) => {
      const lesson = byId.get(row.lessonId);
      const place = lesson ? placeIn(lesson, row, isFinishedNow) : { step: 0, lastStep: 0, exercisesLeft: 0 };
      return [row.lessonId, { ...place, status: statusOf(row), touchedAt: row.touchedAt }];
    }),
  );
}

export async function getLessonProgress(learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  return read(await getDb(), learnerId, lesson);
}

/**
 * Saves this step as the learner's place. The first one makes the lesson started. Only a step that was
 * seen, and is still in the lesson, can count as its end.
 */
export async function recordStep(learnerId: string, lesson: Lesson, shown: ShownStep): Promise<LessonProgress> {
  return record(learnerId, lesson, async (tx, savedTrail) => {
    await tx.update(lessonProgress).set(goTo(lesson, shown, savedTrail)).where(rowOf(learnerId, lesson));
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
 * question the learner compares it themselves and passes a `selfRating`. The question's nodes are saved
 * with it, as the evidence it was at that moment.
 */
export async function recordAnswer(
  learnerId: string,
  lesson: Lesson,
  answer: { questionId: string; response: string[]; selfRating?: Answer["result"] },
): Promise<Answer["result"]> {
  const { questionId, selfRating } = answer;
  const question = questionsOf(lesson).find(({ id }) => id === questionId);
  if (!question) throw new LessonChangedError(`The lesson "${lesson.id}" has no question "${questionId}".`);
  const response = readResponse(question, answer.response);
  if (!response) throw new LessonChangedError(`This answer does not fit the question "${questionId}".`);
  const result = judge(question, response, selfRating);
  await record(learnerId, lesson, async (tx) => {
    await tx.insert(questionAnswer).values({ learnerId, lessonId: lesson.id, questionId, nodeIds: question.nodes, response, result });
  });
  return result;
}

const rowOf = (learnerId: string, { id }: Lesson) =>
  and(eq(lessonProgress.learnerId, learnerId), eq(lessonProgress.lessonId, id));

/**
 * Saves one event and decides if the lesson is done with it. Touching the lesson's row first makes
 * events of one lesson wait for each other, so two at once cannot both miss that it is done.
 */
async function record(
  learnerId: string,
  lesson: Lesson,
  save: (tx: Tx, savedTrail: string[]) => Promise<void>,
): Promise<LessonProgress> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(lessonProgress)
      .values({ learnerId, lessonId: lesson.id, trail: trailTo(lesson, 0) })
      .onConflictDoUpdate({
        target: [lessonProgress.learnerId, lessonProgress.lessonId],
        set: { touchedAt: sql`now()` },
      })
      .returning({ trail: lessonProgress.trail });
    await save(tx, saved?.trail ?? []);
    const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
    const exercises = await readExercises(tx, learnerId, [lesson]);
    const isDone = [...exercises.keys()].every(isFinishedIn(exercises));
    if (row && !row.doneAt && isDone && hasReachedEnd(lesson, row)) {
      await tx.update(lessonProgress).set({ doneAt: sql`now()` }).where(rowOf(learnerId, lesson));
    }
    return read(tx, learnerId, lesson);
  });
}

async function read(tx: Tx, learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
  const exercises = await readExercises(tx, learnerId, [lesson]);
  const answers = await readAnswers(tx, learnerId, lesson);
  const place = row
    ? placeIn(lesson, row, isFinishedIn(exercises))
    : { step: 0, lastStep: lesson.steps.length - 1, exercisesLeft: 0 };
  return { ...place, status: row ? statusOf(row) : "new", exercises, answers };
}

async function readExercises(tx: Tx, learnerId: string, lessons: Lesson[]): Promise<Exercises> {
  const ids = lessons.flatMap(exercisesOf).map(({ id }) => id);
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
  const questions = new Map(questionsOf(lesson).map((question) => [question.id, question]));
  const ids = [...questions.keys()];
  if (!ids.length) return new Map();
  const { questionId, response, result, answeredAt } = questionAnswer;
  const rows = await tx
    .selectDistinctOn([questionId], { questionId, response, result })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), inArray(questionId, ids)))
    .orderBy(questionId, desc(answeredAt));
  return new Map(
    rows.flatMap((row) => {
      const question = questions.get(row.questionId);
      const chosen = question && readResponse(question, row.response);
      // The answer in the vault may have been corrected since, so options are compared again.
      return chosen ? [[row.questionId, { response: chosen, result: judge(question, chosen, row.result) }]] : [];
    }),
  );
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
  throw new LessonChangedError(`The lesson "${lesson.id}" has no exercise "${id}".`);
}

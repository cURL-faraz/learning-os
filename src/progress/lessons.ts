import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Attempt } from "@/attempts";
import type { Exercise, Lesson, Part, Question } from "@/content";
import { exerciseAttempt, getDb, lessonProgress, openedSolution, questionAnswer, skippedExercise, type Db } from "@/db";
import { getStops } from "@/marks";
import { storable } from "@/text";
import type { Evidence, SavedAnswer } from "./evidence";
import { judge, LessonChangedError, readResponse, type Answer } from "./answers";
import { goTo, hasReachedEnd, nowhere, placeIn, stepOf, trailTo, type Place, type ShownStep, type Trails } from "./place";

export type LessonStatus = "new" | "started" | "done";

/** `left` still holds the lesson back (ADR 9). */
export interface ExerciseProgress {
  state: "passed" | "skipped" | "left";
  /** Opened before passing. */
  solutionOpened: boolean;
  isToReview: boolean;
}

export interface QuestionProgress {
  state: "answered" | "left";
  /** The latest one, when it still fits the question. */
  answer: Answer | null;
  isToReview: boolean;
}

/** What the learner did with every exercise and question of some lessons, by id. Ids are used once in the vault. */
interface Work {
  exercises: ReadonlyMap<string, ExerciseProgress>;
  questions: ReadonlyMap<string, QuestionProgress>;
}

export interface LessonProgress extends Place, Work {
  status: LessonStatus;
  /** The last step the lesson has now was seen. */
  isEndSeen: boolean;
  /** The step that was saved as the place, counted from 0, also when less than that is left. */
  savedStep: number;
  /** The furthest step that was seen, counted from 0. Going back does not lower it. */
  furthestStep: number;
}

/** One started or done lesson. */
export interface LessonRecord extends Place {
  status: Exclude<LessonStatus, "new">;
  /** When the learner last worked on it, which a visit from Review is not. */
  touchedAt: Date;
  doneAt: Date | null;
}

export interface EventOptions {
  /**
   * The learner came from Review to one exercise or question, and is not working on the lesson. What they
   * do counts, but neither their place nor which lesson was last worked on changes.
   */
  isVisit?: boolean | undefined;
}

type Tx = Pick<Db, "select" | "selectDistinctOn" | "insert" | "update">;

const statusOf = ({ doneAt }: { doneAt: Date | null }) => (doneAt ? "done" : "started");

const isLeftIn = ({ exercises, questions }: Work) => (part: Part): boolean => {
  if (part.kind === "exercise") return exercises.get(part.exercise.id)?.state === "left";
  return part.kind === "question" && questions.get(part.question.id)?.state === "left";
};

/** In the order they were started. */
export const readLessonRows = (db: Pick<Db, "select">, learnerId: string) => db.select().from(lessonProgress).where(eq(lessonProgress.learnerId, learnerId)).orderBy(lessonProgress.startedAt);

/**
 * Every lesson the learner started or finished, by id and in the order they were started, with the place
 * in the lesson as it is now. Lessons that are not here are new. One that was not passed in keeps its status, at step 0.
 * A stop mark starts a lesson too, when its place could not be saved.
 */
export async function getProgress(
  learnerId: string,
  lessons: Iterable<Lesson>,
  evidence?: Evidence,
): Promise<ReadonlyMap<string, LessonRecord>> {
  const db = await getDb();
  const byId = new Map([...lessons].map((lesson) => [lesson.id, lesson]));
  const rows = evidence?.lessons ?? (await readLessonRows(db, learnerId));
  const isLeft = isLeftIn(await readWork(db, learnerId, [...byId.values()], evidence));
  const stops = await getStops(db, learnerId, byId.values());
  const records = new Map(
    rows.map((row): [string, LessonRecord] => {
      const lesson = byId.get(row.lessonId);
      const place = lesson ? placeIn(lesson, row, isLeft, stops.get(lesson.id)?.step) : { step: 0, lastStep: 0, exercisesLeft: 0, questionsLeft: 0, isAtStop: false };
      return [row.lessonId, { ...place, status: statusOf(row), touchedAt: row.touchedAt, doneAt: row.doneAt }];
    }),
  );
  for (const [id, { step, markedAt }] of stops) {
    const lesson = byId.get(id);
    if (lesson && !records.has(id)) records.set(id, { ...placeIn(lesson, nowhere, isLeft, step), status: "started", touchedAt: markedAt, doneAt: null });
  }
  return records;
}

export async function getLessonProgress(learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  return read(await getDb(), learnerId, lesson);
}

/**
 * Saves this step as the learner's place. The first one makes the lesson started. Only a step that was
 * seen, and is still in the lesson, can count as its end.
 */
export async function recordStep(learnerId: string, lesson: Lesson, shown: ShownStep, options?: EventOptions): Promise<LessonProgress> {
  return record(learnerId, lesson, options, async (tx, saved) => {
    const place = goTo(lesson, shown, saved);
    await tx
      .update(lessonProgress)
      .set(options?.isVisit ? { ...place, trail: saved.trail } : place)
      .where(rowOf(learnerId, lesson));
  });
}

/** Only a page from before code was saved leaves the rest out. */
type NewAttempt = Pick<Attempt, "passed" | "durationMs"> & { [Key in "id" | "code" | "results"]?: Attempt[Key] | undefined };

/** One run of an exercise's tests. The same id twice is saved once. */
export async function recordAttempt(
  learnerId: string,
  lesson: Lesson,
  exerciseId: string,
  { id, passed, durationMs, code = null, results = null }: NewAttempt,
  options?: EventOptions,
): Promise<LessonProgress> {
  requireExercise(lesson, exerciseId);
  return record(learnerId, lesson, options, async (tx) => {
    await tx
      .insert(exerciseAttempt)
      .values({
        ...(id && { id }),
        learnerId,
        lessonId: lesson.id,
        exerciseId,
        passed,
        durationMs: Math.round(durationMs),
        code: code === null ? null : storable(code),
        results: results && (JSON.parse(JSON.stringify(results), (_, value: unknown) => (typeof value === "string" ? storable(value) : value)) as unknown),
      })
      .onConflictDoNothing();
  });
}

export async function recordSolutionOpened(
  learnerId: string,
  lesson: Lesson,
  exerciseId: string,
  options?: EventOptions,
): Promise<LessonProgress> {
  requireExercise(lesson, exerciseId);
  return record(learnerId, lesson, options, async (tx) => {
    const passed = await passedAmong(tx, learnerId, [exerciseId]);
    await tx
      .insert(openedSolution)
      .values({ learnerId, exerciseId, lessonId: lesson.id, beforePassing: !passed.has(exerciseId) })
      .onConflictDoNothing();
  });
}

/** "Skip for now". An exercise that has passed is not skipped by it. */
export async function recordSkip(
  learnerId: string,
  lesson: Lesson,
  exerciseId: string,
  options?: EventOptions,
): Promise<LessonProgress> {
  requireExercise(lesson, exerciseId);
  return record(learnerId, lesson, options, async (tx) => {
    const passed = await passedAmong(tx, learnerId, [exerciseId]);
    if (passed.has(exerciseId)) return;
    await tx.insert(skippedExercise).values({ learnerId, exerciseId, lessonId: lesson.id }).onConflictDoNothing();
  });
}

/**
 * Saves an answer; the lesson's progress then has how it went. Chosen options are compared with the answer; for a short
 * question the learner compares it themselves and passes a `selfRating`. The question's nodes are saved
 * with it, as the evidence it was at that moment.
 */
export async function recordAnswer(
  learnerId: string,
  lesson: Lesson,
  answer: { questionId: string; response: string[]; selfRating?: Answer["result"] },
  options?: EventOptions,
): Promise<LessonProgress> {
  const { questionId, selfRating } = answer;
  const question = questionsOf(lesson).find(({ id }) => id === questionId);
  if (!question) throw new LessonChangedError(`The lesson "${lesson.id}" has no question "${questionId}".`);
  const response = readResponse(question, answer.response);
  if (!response) throw new LessonChangedError(`This answer does not fit the question "${questionId}".`);
  const result = judge(question, response, selfRating);
  return record(learnerId, lesson, options, async (tx) => {
    // The clock, not the start of the transaction, which may have waited for a later one: the latest answer counts.
    const answeredAt = sql`clock_timestamp()`;
    await tx
      .insert(questionAnswer)
      .values({ learnerId, lessonId: lesson.id, questionId, nodeIds: question.nodes, response, result, answeredAt });
  });
}

const rowOf = (learnerId: string, { id }: Lesson) =>
  and(eq(lessonProgress.learnerId, learnerId), eq(lessonProgress.lessonId, id));

/**
 * Saves one event and decides if the lesson is done with it. Writing the lesson's row first makes
 * events of one lesson wait for each other, so two at once cannot both miss that it is done.
 */
async function record(
  learnerId: string,
  lesson: Lesson,
  options: EventOptions | undefined,
  save: (tx: Tx, saved: Trails) => Promise<void>,
): Promise<LessonProgress> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [saved] = await tx
      .insert(lessonProgress)
      .values({ learnerId, lessonId: lesson.id, trail: trailTo(lesson, 0) })
      .onConflictDoUpdate({
        target: [lessonProgress.learnerId, lessonProgress.lessonId],
        set: { touchedAt: options?.isVisit ? sql`${lessonProgress.touchedAt}` : sql`now()` },
      })
      .returning({ trail: lessonProgress.trail, furthestTrail: lessonProgress.furthestTrail });
    await save(tx, saved ?? { trail: [], furthestTrail: null });
    const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
    const isLeft = isLeftIn(await readWork(tx, learnerId, [lesson]));
    if (row && !row.doneAt && hasReachedEnd(lesson, row) && !partsOf(lesson).some(isLeft)) {
      await tx.update(lessonProgress).set({ doneAt: sql`now()` }).where(rowOf(learnerId, lesson));
    }
    return read(tx, learnerId, lesson);
  });
}

async function read(tx: Tx, learnerId: string, lesson: Lesson): Promise<LessonProgress> {
  const [row] = await tx.select().from(lessonProgress).where(rowOf(learnerId, lesson));
  const work = await readWork(tx, learnerId, [lesson]);
  const stopStep = (await getStops(tx, learnerId, [lesson])).get(lesson.id)?.step;
  return {
    ...placeIn(lesson, row ?? nowhere, isLeftIn(work), stopStep),
    status: row ? statusOf(row) : stopStep === undefined ? "new" : "started",
    isEndSeen: row !== undefined && hasReachedEnd(lesson, row),
    savedStep: row ? stepOf(lesson, row.trail) : 0,
    furthestStep: row ? stepOf(lesson, row.furthestTrail ?? row.trail) : 0,
    ...work,
  };
}

/** The learner's latest answer to every question of these lessons, by question id. */
export async function getAnswers(learnerId: string, lessons: Iterable<Lesson>): Promise<ReadonlyMap<string, QuestionProgress>> {
  return readQuestions(await getDb(), learnerId, [...lessons]);
}

/** The one place that says what is left and what is to review (ADR 9). */
export async function readWork(tx: Tx, learnerId: string, lessons: Lesson[], evidence?: Evidence): Promise<Work> {
  return {
    exercises: await readExercises(tx, learnerId, lessons, evidence),
    questions: evidence ? progressOf(lessons.flatMap(questionsOf), evidence.answers) : await readQuestions(tx, learnerId, lessons),
  };
}

type ExerciseEvents = Pick<Evidence, "passed" | "opened" | "skipped">;

async function readExercises(tx: Tx, learnerId: string, lessons: Lesson[], evidence?: ExerciseEvents): Promise<Work["exercises"]> {
  const ids = lessons.flatMap(exercisesOf).map(({ id }) => id);
  if (!ids.length) return new Map<string, ExerciseProgress>();
  const { passed, opened, skipped } = evidence ?? {
    passed: await passedAmong(tx, learnerId, ids),
    opened: await openedAmong(tx, learnerId, ids),
    skipped: await skippedAmong(tx, learnerId, ids),
  };
  return new Map<string, ExerciseProgress>(
    ids.map((id) => {
      const state = passed.has(id) ? "passed" : skipped.has(id) ? "skipped" : "left";
      const solutionOpened = opened.has(id);
      return [id, { state, solutionOpened, isToReview: state === "skipped" || (state === "left" && solutionOpened) }];
    }),
  );
}

const idsOf = (rows: { exerciseId: string }[]): Set<string> => new Set(rows.map(({ exerciseId }) => exerciseId));

/** Those of these exercises that have passed, or of all. */
export async function passedAmong(tx: Pick<Db, "selectDistinctOn">, learnerId: string, ids?: string[]): Promise<Set<string>> {
  const { exerciseId, learnerId: who, passed } = exerciseAttempt;
  return idsOf(await tx.selectDistinctOn([exerciseId], { exerciseId }).from(exerciseAttempt).where(and(eq(who, learnerId), ids && inArray(exerciseId, ids), eq(passed, true))));
}

/** The same for those whose solution was opened before they passed. */
export async function openedAmong(tx: Pick<Db, "select">, learnerId: string, ids?: string[]): Promise<Set<string>> {
  const { exerciseId, learnerId: who, beforePassing } = openedSolution;
  return idsOf(await tx.select({ exerciseId }).from(openedSolution).where(and(eq(who, learnerId), ids && inArray(exerciseId, ids), eq(beforePassing, true))));
}

export async function skippedAmong(tx: Pick<Db, "select">, learnerId: string, ids?: string[]): Promise<Set<string>> {
  const { exerciseId, learnerId: who } = skippedExercise;
  return idsOf(await tx.select({ exerciseId }).from(skippedExercise).where(and(eq(who, learnerId), ids && inArray(exerciseId, ids))));
}

const readQuestions = (tx: Tx, learnerId: string, lessons: Lesson[]) => readAnswersTo(tx, learnerId, lessons.flatMap(questionsOf));

export async function readAnswersTo(tx: Tx, learnerId: string, questions: Question[]): Promise<Work["questions"]> {
  if (!questions.length) return new Map<string, QuestionProgress>();
  const { questionId, response, result, answeredAt } = questionAnswer;
  const rows = await tx
    .selectDistinctOn([questionId], { questionId, response, result })
    .from(questionAnswer)
    .where(and(eq(questionAnswer.learnerId, learnerId), inArray(questionId, questions.map(({ id }) => id))))
    .orderBy(questionId, desc(answeredAt), desc(questionAnswer.id));
  return progressOf(questions, rows);
}

/** From these answers, of which the last one to a question is the latest. */
export function progressOf(questions: readonly Question[], answers: readonly Pick<SavedAnswer, "questionId" | "response" | "result">[]): Work["questions"] {
  const latest = new Map(answers.map((row) => [row.questionId, row]));
  return new Map<string, QuestionProgress>(
    questions.map((question) => {
      const saved = latest.get(question.id);
      const chosen = saved && readResponse(question, saved.response);
      // Not answered as it is now, but one that did not go well before does not drop out of Review by an edit.
      if (!chosen) return [question.id, { state: "left", answer: null, isToReview: saved !== undefined && saved.result !== "got-it" }];
      // The answer in the vault may have been corrected since, so options are compared again.
      const answer = { response: chosen, result: judge(question, chosen, saved.result) };
      return [question.id, { state: "answered", answer, isToReview: answer.result !== "got-it" }];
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

export function requireExercise(lesson: Lesson, id: string): void {
  if (exercisesOf(lesson).some((exercise) => exercise.id === id)) return;
  throw new LessonChangedError(`The lesson "${lesson.id}" has no exercise "${id}".`);
}

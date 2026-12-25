import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const moment = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => moment("created_at").notNull().defaultNow();
const updatedAt = () => moment("updated_at").notNull().defaultNow();

// The three login tables. Column keys are the ones Better Auth expects.

export const learner = pgTable("learner", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const loginSession = pgTable(
  "login_session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("learner_id")
      .notNull()
      .references(() => learner.id, { onDelete: "cascade" }),
    expiresAt: moment("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("login_session_learner_id_idx").on(table.userId)],
);

export const loginAccount = pgTable(
  "login_account",
  {
    id: text("id").primaryKey(),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    userId: text("learner_id")
      .notNull()
      .references(() => learner.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: moment("access_token_expires_at"),
    refreshTokenExpiresAt: moment("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("login_account_learner_id_idx").on(table.userId),
    uniqueIndex("login_account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

/** The last good copy of the vault, one row per content source (ADR 7). The vault stays the owner. */
export const vaultSnapshot = pgTable("vault_snapshot", {
  source: text("source").primaryKey(),
  version: text("version").notNull(),
  /** JSON with the text of each file and the names of those left out. The content module owns its schema. */
  files: text("files").notNull(),
  refreshedAt: moment("refreshed_at").notNull(),
  /** When the last refresh began, good or failed. A slower, older refresh never overwrites a newer one. */
  attemptedAt: moment("attempted_at").notNull(),
  failure: text("failure"),
});

// What the learner did. The progress module owns these tables. Lessons, exercises and questions live
// in the vault, so their ids are plain text here and may name something that no longer exists.

const learnerId = () =>
  text("learner_id")
    .notNull()
    .references(() => learner.id, { onDelete: "cascade" });

export const lessonProgress = pgTable(
  "lesson_progress",
  {
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    /** Titles of the steps up to and including the current one. They find the place after an edit. */
    trail: text("trail").array().notNull(),
    /** The same up to the furthest step that was seen, which going back does not change. Null when the lesson was last open before this was kept. */
    furthestTrail: text("furthest_trail").array(),
    startedAt: moment("started_at").notNull().defaultNow(),
    touchedAt: moment("touched_at").notNull().defaultNow(),
    /** The trail when the last step was reached. Steps added after it still have to be seen. */
    endTrail: text("end_trail").array(),
    doneAt: moment("done_at"),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.lessonId] })],
);

export const exerciseAttempt = pgTable(
  "exercise_attempt",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    exerciseId: text("exercise_id").notNull(),
    passed: boolean("passed").notNull(),
    durationMs: integer("duration_ms").notNull(),
    /** Null when it was too long, and for attempts from before code was saved, which have no results either. */
    code: text("code"),
    /** The attempts module owns its shape. */
    results: jsonb("results").$type<unknown>(),
    attemptedAt: moment("attempted_at").notNull().defaultNow(),
  },
  (table) => [index("exercise_attempt_exercise_idx").on(table.learnerId, table.exerciseId)],
);

/** The first time a solution was opened. */
export const openedSolution = pgTable(
  "opened_solution",
  {
    learnerId: learnerId(),
    exerciseId: text("exercise_id").notNull(),
    lessonId: text("lesson_id").notNull(),
    /** False when the learner only looked at it after passing. */
    beforePassing: boolean("before_passing").notNull(),
    openedAt: moment("opened_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.exerciseId] })],
);

/** The first time "Skip for now" was pressed. A skip counts until the exercise passes. */
export const skippedExercise = pgTable(
  "skipped_exercise",
  {
    learnerId: learnerId(),
    exerciseId: text("exercise_id").notNull(),
    lessonId: text("lesson_id").notNull(),
    skippedAt: moment("skipped_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.exerciseId] })],
);

export const questionAnswer = pgTable(
  "question_answer",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    questionId: text("question_id").notNull(),
    /** The roadmap nodes the question gave evidence for when it was answered. */
    nodeIds: text("node_ids").array().notNull(),
    /** The chosen options, or the one text that was written. The progress module checks it when reading. */
    response: jsonb("response").$type<unknown>().notNull(),
    result: text("result", { enum: ["got-it", "partly", "not-yet"] }).notNull(),
    answeredAt: moment("answered_at").notNull().defaultNow(),
    /** When the learner compared an answer from an interview, and so saw the right one. Null means the same as `answered_at`. */
    comparedAt: moment("compared_at"),
    /** The quiz it was given in. Null for one given in a lesson or on Review. */
    quizId: uuid("quiz_id").references(() => quiz.id, { onDelete: "set null" }),
    /** The mock interview it was given in. */
    interviewId: uuid("interview_id").references(() => interview.id, { onDelete: "set null" }),
  },
  (table) => [
    index("question_answer_question_idx").on(table.learnerId, table.questionId),
    // A quiz asks each question once, also with two screens open.
    uniqueIndex("question_answer_quiz_idx").on(table.quizId, table.questionId),
    uniqueIndex("question_answer_interview_idx").on(table.interviewId, table.questionId),
  ],
);

/**
 * A quiz. It follows its file until it is opened, and stays as it is from then on (ADR 13). The quiz module
 * owns it; what was answered is in `question_answer`.
 */
export const quiz = pgTable(
  "quiz",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: learnerId(),
    origin: text("origin", { enum: ["exchange", "bank"] }).notNull(),
    /** The day it is for, where its author is. One from the bank is for the learner's own day. */
    day: date("day", { mode: "string" }).notNull(),
    title: text("title").notNull(),
    /** With their answers. The quiz module checks them. */
    questions: jsonb("questions").$type<unknown>().notNull(),
    /** Goes up when a corrected file takes the place of the first. A page names the one it shows. */
    revision: integer("revision").notNull().default(1),
    openedAt: moment("opened_at"),
    /** When its last question was answered. */
    finishedAt: moment("finished_at"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("quiz_exchange_day_idx").on(table.learnerId, table.day).where(sql`${table.origin} = 'exchange'`),
    uniqueIndex("quiz_bank_day_idx").on(table.learnerId, table.day).where(sql`${table.origin} = 'bank'`),
  ],
);

/**
 * A mock interview, with its questions as they were when it began (ADR 13). The quiz module owns it. An answer
 * goes to `question_answer` once the learner has compared it.
 */
export const interview = pgTable(
  "interview",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: learnerId(),
    minutes: integer("minutes").notNull(),
    questions: jsonb("questions").$type<unknown>().notNull(),
    /** By question id: what was chosen or written, or null when it was left out. */
    given: jsonb("given").$type<Record<string, string[] | null>>().notNull().default({}),
    /** By question id: when that was. Those from before this was kept are not in it. */
    givenAt: jsonb("given_at").$type<Record<string, string>>().notNull().default({}),
    beganAt: moment("began_at").notNull(),
    /** Null for one that is not over, or that was left and ended by itself. */
    endedAt: moment("ended_at"),
    /** When its last answer was compared. */
    finishedAt: moment("finished_at"),
  },
  (table) => [index("interview_learner_idx").on(table.learnerId, table.beganAt)],
);

/** The learner's last choices on Today and Roadmap, the same on every device. */
export const learnerChoice = pgTable("learner_choice", {
  learnerId: learnerId().primaryKey(),
  minutes: integer("minutes"),
  /** The local day the minutes were chosen for. */
  minutesDay: date("minutes_day", { mode: "string" }),
  depth: text("depth", { enum: ["job-ready", "deep"] }),
});

/**
 * What the learner put on a lesson's text. It finds its place by quote (ADR 10), so the title and the
 * texts are as they were when it was made. The marks module owns it. A new kind needs no migration.
 */
export const mark = pgTable(
  "mark",
  {
    /** Made by the page. */
    id: uuid("id").primaryKey(),
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    kind: text("kind", { enum: ["highlight", "stop"] }).notNull(),
    /** Only a highlight has one. */
    meaning: text("meaning", { enum: ["key-idea", "example", "confusing"] }),
    stepTitle: text("step_title").notNull(),
    quote: text("quote").notNull(),
    before: text("before").notNull(),
    after: text("after").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("mark_lesson_idx").on(table.learnerId, table.lessonId),
    uniqueIndex("mark_one_stop_idx").on(table.learnerId, table.lessonId).where(sql`${table.kind} = 'stop'`),
  ],
);

/**
 * A question the learner parked while reading. Like a mark it finds its place by quote (ADR 10); one
 * about a whole step has no quote. The questions module owns it.
 */
export const parkedQuestion = pgTable(
  "parked_question",
  {
    /** Made by the page. */
    id: uuid("id").primaryKey(),
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    /** The short code by which an answer from outside names it. */
    ref: text("ref").notNull(),
    stepTitle: text("step_title").notNull(),
    quote: text("quote").notNull(),
    before: text("before").notNull(),
    after: text("after").notNull(),
    question: text("question").notNull(),
    /** In the learner's own words. */
    ownAnswer: text("own_answer"),
    /** From the answer provider, as Markdown. Checked, but still only data (ADR 11). */
    answer: text("answer"),
    /** Titles, or https links. */
    sources: jsonb("sources").$type<string[]>(),
    answeredAt: moment("answered_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("parked_question_lesson_idx").on(table.learnerId, table.lessonId),
    uniqueIndex("parked_question_ref_idx").on(table.ref),
  ],
);

/**
 * What the app knows of its files in the two private repositories (ADR 11), so that it asks GitHub only
 * when something may differ. The sync module owns both tables. Deleting their rows loses nothing: the
 * files are compared with the repository again.
 */
export const syncState = pgTable(
  "sync_state",
  {
    learnerId: learnerId(),
    kind: text("kind", { enum: ["notes", "due", "answers", "quizzes"] }).notNull(),
    repository: text("repository").notNull(),
    /** By path: the hash of a file that was written or what it says, or what became of one that was read. The sync module checks it. */
    files: jsonb("files").$type<unknown>(),
    /** The last time everything was as it should be. Null: look again at the next chance. */
    checkedAt: moment("checked_at"),
    /** The last commit the app made. */
    writtenAt: moment("written_at"),
    /** In plain words. Null after a try that worked. */
    failure: text("failure"),
    /** After a failure: not before this moment. */
    retryAt: moment("retry_at"),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.kind, table.repository] })],
);

/** Only one server instance syncs at a time. What others ask meanwhile is remembered here. */
export const syncRun = pgTable("sync_run", {
  learnerId: learnerId().primaryKey(),
  askedAt: moment("asked_at").notNull(),
  holder: uuid("holder"),
  /** A holder that ended early is not waited for longer than this. */
  heldUntil: moment("held_until"),
  /** Someone is waiting for the next run, so it begins without waiting for a quiet moment. */
  isUrgent: boolean("is_urgent").notNull().default(false),
});

/** What the learner wrote on a lesson's cheat sheet, as Markdown. The notes module owns it. */
export const ownNotes = pgTable(
  "own_notes",
  {
    learnerId: learnerId(),
    lessonId: text("lesson_id").notNull(),
    text: text("text").notNull(),
    /** Goes up with each save. A page names the one it started from, so that it never overwrites a later one. */
    version: integer("version").notNull(),
    savedAt: moment("saved_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.lessonId] })],
);

/** The minutes the learner studied on each of their days. The studytime module owns both tables. */
export const studyTime = pgTable(
  "study_time",
  {
    learnerId: learnerId(),
    day: date("day", { mode: "string" }).notNull(),
    kind: text("kind", { enum: ["lesson", "quiz", "review", "interview"] }).notNull(),
    minutes: integer("minutes").notNull(),
  },
  (table) => [primaryKey({ columns: [table.learnerId, table.day, table.kind] })],
);

/** Up to when study time is counted, so that no stretch of time counts twice. One row, for all tabs and devices. */
export const studyClock = pgTable("study_clock", {
  learnerId: learnerId().primaryKey(),
  countedUntil: moment("counted_until").notNull(),
  /** The last message that counted. */
  messageId: uuid("message_id").notNull(),
});

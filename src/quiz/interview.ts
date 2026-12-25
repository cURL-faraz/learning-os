import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb, interview, type Db } from "@/db";
import { getInterviewAnswers, LessonChangedError, readResponse, recordQuestionAnswer, type Answer } from "@/progress";
import type { AskedQuestion } from "./file";
import { parseQuestions, type Reader } from "./quizzes";

const MINUTE = 60_000;
/** An interview that is left for this long ends by itself. */
const LONGEST = 24 * 60 * MINUTE;

export interface InterviewQuestion extends AskedQuestion {
  /** What was chosen or written. Null when it was left out, undefined when it was not dealt with. */
  given: string[] | null | undefined;
  /** Once it was compared. */
  answer: Answer | null;
}

export interface Interview {
  id: string;
  minutes: number;
  beganAt: Date;
  endsAt: Date;
  /**
   * `running` also when time is up, until the current answer is given. `left` ended by itself after a day: the
   * current answer, if it is still in a browser, can be given even then. `ended` takes nothing any more.
   */
  state: "running" | "left" | "ended";
  questions: InterviewQuestion[];
}

type Row = typeof interview.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function stateOf({ beganAt, endedAt }: Row, now: Date): Interview["state"] {
  if (endedAt) return "ended";
  return now.getTime() - beganAt.getTime() >= LONGEST ? "left" : "running";
}

const endOf = ({ beganAt, minutes }: Row) => new Date(beganAt.getTime() + minutes * MINUTE);

async function read(db: Reader, row: Row, now: Date): Promise<Interview> {
  const { id, minutes, beganAt, given } = row;
  const answers = (await getInterviewAnswers(db, row.learnerId, [id])).get(id);
  const questions = parseQuestions(row.questions).map((asked) => ({ ...asked, given: given[asked.question.id], answer: answers?.get(asked.question.id) ?? null }));
  return { id, minutes, beganAt, endsAt: endOf(row), state: stateOf(row, now), questions };
}

const hasWords = ({ questions }: Interview) => questions.some(({ given, answer }) => given && !answer);
const mine = (learnerId: string, id: string) => and(eq(interview.learnerId, learnerId), eq(interview.id, id));

export async function getInterview(learnerId: string, id: string, now = new Date()): Promise<Interview | null> {
  const db = await getDb();
  const [row] = await db.select().from(interview).where(mine(learnerId, id));
  return row ? read(db, row, now) : null;
}

/** Those in which something is left to do, the latest first. */
async function readOpen(learnerId: string, now: Date): Promise<Interview[]> {
  const db = await getDb();
  const rows = await db.select().from(interview).where(and(eq(interview.learnerId, learnerId), isNull(interview.finishedAt))).orderBy(desc(interview.beganAt));
  const all = await Promise.all(rows.map((row) => read(db, row, now)));
  return all.filter((one) => one.state === "running" || hasWords(one));
}

/** The latest that is running, or that has answers to compare. */
export async function getOpenInterview(learnerId: string, now = new Date()): Promise<Interview | null> {
  return (await readOpen(learnerId, now))[0] ?? null;
}

/** The questions that open interviews ask or have answers to compare for. */
export async function getWaitingQuestions(learnerId: string, now: Date): Promise<string[]> {
  return (await readOpen(learnerId, now)).flatMap(({ state, questions }) =>
    questions.flatMap(({ question, given, answer }) => (!answer && (given ?? (state === "running" && given === undefined)) ? question.id : [])));
}

/** The lock makes two at once wait for each other. Null when there is no such interview. */
async function change(learnerId: string, id: string, now: Date, work: (tx: Tx, row: Row, current: Interview) => Promise<Partial<Row>>): Promise<Interview | null> {
  return (await getDb()).transaction(async (tx) => {
    const [row] = await tx.select().from(interview).where(mine(learnerId, id)).for("update");
    if (!row) return null;
    const changed = { ...row, ...(await work(tx, row, await read(tx, row, now))) };
    const after = await read(tx, changed, now);
    const isFinished = after.state !== "running" && !hasWords(after);
    const { given, endedAt } = changed;
    await tx.update(interview).set({ given, endedAt, finishedAt: isFinished ? (row.finishedAt ?? now) : null }).where(mine(learnerId, id));
    return after;
  });
}

export interface GivenAnswer {
  questionId: string;
  /** Null leaves the question out. */
  response: string[] | null;
  /** The learner ends the interview with it. */
  isEnd: boolean;
}

/**
 * Takes the answer to the current question, as it is and without a result. The first answer stays: what comes
 * for another question changes nothing, and the caller sees that in what it gets. After the time is up it is the last.
 */
export async function giveAnswer(learnerId: string, id: string, { questionId, response, isEnd }: GivenAnswer, now = new Date()): Promise<Interview | null> {
  return change(learnerId, id, now, (_, row, { state, questions }) => {
    if (state === "ended") return Promise.resolve({});
    const isOpen = ({ given }: InterviewQuestion) => given === undefined;
    const current = questions.find(isOpen);
    const isCurrent = current?.question.id === questionId;
    const fitting = response && isCurrent ? readResponse(current.question, response) : null;
    if (isCurrent && fitting === undefined) return Promise.resolve({});
    const isLast = questions.filter(isOpen).length <= 1;
    const isOver = isEnd || (isCurrent && (isLast || state === "left" || now >= endOf(row)));
    return Promise.resolve({ ...(isCurrent && { given: { ...row.given, [questionId]: fitting ?? null } }), ...(isOver && { endedAt: now }) });
  });
}

/** The model answer of a short question, once the interview is over and the learner wrote their own. */
export async function compareGiven(learnerId: string, id: string, questionId: string, now = new Date()): Promise<string | null> {
  const asked = await getInterview(learnerId, id, now);
  const one = asked?.state === "running" ? undefined : asked?.questions.find(({ question }) => question.id === questionId);
  return one?.given && one.question.kind === "short" ? one.question.answer : null;
}

/** Saves how an answer went. Chosen options are judged here; for a short answer the learner says it. The first time counts. */
export async function judgeGiven(learnerId: string, id: string, { questionId, selfRating }: { questionId: string; selfRating?: Answer["result"] | undefined }, now = new Date()): Promise<Interview | null> {
  return change(learnerId, id, now, async (tx, _, { state, questions }) => {
    const asked = questions.find(({ question }) => question.id === questionId);
    if (state === "running" || !asked?.given || asked.answer) return {};
    if (asked.question.kind === "short" && !selfRating) throw new LessonChangedError("A short answer needs the learner's own rating.");
    await recordQuestionAnswer(tx, learnerId, { quizId: null, interviewId: id, lessonId: asked.lessonId, question: asked.question, response: asked.given, selfRating });
    return {};
  });
}

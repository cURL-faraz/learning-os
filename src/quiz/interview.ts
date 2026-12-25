import { and, eq } from "drizzle-orm";
import { getDb, interview, type Db } from "@/db";
import { answersIn, getInterviewAnswers, LessonChangedError, readResponse, recordQuestionAnswer, type Answer } from "@/progress";
import type { AskedQuestion } from "./file";
import { parseQuestions, type Reader } from "./quizzes";
import { getShelf, type InterviewRow, type Shelf } from "./shelf";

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

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function stateOf({ beganAt, endedAt }: InterviewRow, now: Date): Interview["state"] {
  if (endedAt) return "ended";
  return now.getTime() - beganAt.getTime() >= LONGEST ? "left" : "running";
}

const endOf = ({ beganAt, minutes }: InterviewRow) => new Date(beganAt.getTime() + minutes * MINUTE);

function interviewOf(row: InterviewRow, answers: ReadonlyMap<string, Answer> | undefined, now: Date): Interview {
  const { id, minutes, beganAt, given } = row;
  const questions = parseQuestions(row.questions).map((asked) => ({ ...asked, given: given[asked.question.id], answer: answers?.get(asked.question.id) ?? null }));
  return { id, minutes, beganAt, endsAt: endOf(row), state: stateOf(row, now), questions };
}
const read = async (db: Reader, row: InterviewRow, now: Date) => interviewOf(row, (await getInterviewAnswers(db, row.learnerId, [row.id])).get(row.id), now);

const hasWords = ({ questions }: Interview) => questions.some(({ given, answer }) => given && !answer);
const mine = (learnerId: string, id: string) => and(eq(interview.learnerId, learnerId), eq(interview.id, id));

export async function getInterview(learnerId: string, id: string, now = new Date()): Promise<Interview | null> {
  const db = await getDb();
  const [row] = await db.select().from(interview).where(mine(learnerId, id));
  return row ? read(db, row, now) : null;
}

/** Those in which something is left to do, the latest first. */
const openOn = ({ interviews, answers }: Shelf, now: Date): Interview[] =>
  interviews.flatMap((row) => (row.finishedAt ? [] : interviewOf(row, answersIn(answers, "interviewId", row.id), now))).filter((one) => one.state === "running" || hasWords(one));

/** The latest that is running, or that has answers to compare. */
export async function getOpenInterview(learnerId: string, now = new Date(), shelf?: Shelf): Promise<Interview | null> {
  return openOn(shelf ?? (await getShelf(learnerId)), now)[0] ?? null;
}

export interface LeftInterview {
  id: string;
  beganAt: Date;
  /** The one it was at. Words for it can still be in a browser, and can still be given. */
  questionId: string;
}

/** Those that ended by themselves before their current question had an answer, the latest first. */
export async function getLeftInterviews(learnerId: string, now = new Date(), shelf?: Shelf): Promise<LeftInterview[]> {
  return (shelf ?? (await getShelf(learnerId))).interviews.flatMap((row) => {
    const current = stateOf(row, now) === "left" ? parseQuestions(row.questions).find(({ question }) => row.given[question.id] === undefined) : undefined;
    return current ? [{ id: row.id, beganAt: row.beganAt, questionId: current.question.id }] : [];
  });
}

/** The questions that open interviews ask or have answers to compare for. */
export const waitingInInterviews = (shelf: Shelf, now: Date): string[] =>
  openOn(shelf, now).flatMap(({ state, questions }) =>
    questions.flatMap(({ question, given, answer }) => (!answer && (given ?? (state === "running" && given === undefined)) ? question.id : [])));

/** The lock makes two at once wait for each other. Null when there is no such interview. */
async function change(learnerId: string, id: string, now: Date, work: (tx: Tx, row: InterviewRow, current: Interview) => Promise<Partial<InterviewRow>>): Promise<Interview | null> {
  return (await getDb()).transaction(async (tx) => {
    const [row] = await tx.select().from(interview).where(mine(learnerId, id)).for("update");
    if (!row) return null;
    const changed = { ...row, ...(await work(tx, row, await read(tx, row, now))) };
    const after = await read(tx, changed, now);
    const isFinished = after.state !== "running" && !hasWords(after);
    const { given, givenAt, endedAt } = changed;
    await tx.update(interview).set({ given, givenAt, endedAt, finishedAt: isFinished ? (row.finishedAt ?? now) : null }).where(mine(learnerId, id));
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
    return Promise.resolve({ ...(isCurrent && { given: { ...row.given, [questionId]: fitting ?? null }, givenAt: { ...row.givenAt, [questionId]: now.toISOString() } }), ...(isOver && { endedAt: now }) });
  });
}

/** The model answer of a short question, once the interview is over and the learner wrote their own. */
export async function compareGiven(learnerId: string, id: string, questionId: string, now = new Date()): Promise<string | null> {
  const asked = await getInterview(learnerId, id, now);
  const one = asked?.state === "running" ? undefined : asked?.questions.find(({ question }) => question.id === questionId);
  return one?.given && one.question.kind === "short" ? one.question.answer : null;
}

/** It counts from when it was given, however late it is compared. The day of comparing is one more on which it was seen (`seenIn`). Before that moment was kept: from when the interview ended. */
const givenAtOf = (row: InterviewRow, questionId: string) => {
  const at = row.givenAt[questionId];
  return at === undefined ? (row.endedAt ?? endOf(row)) : new Date(at);
};

/** Saves how an answer went. Chosen options are judged here; for a short answer the learner says it. The first time counts. */
export async function judgeGiven(learnerId: string, id: string, { questionId, selfRating }: { questionId: string; selfRating?: Answer["result"] | undefined }, now = new Date()): Promise<Interview | null> {
  return change(learnerId, id, now, async (tx, row, { state, questions }) => {
    const asked = questions.find(({ question }) => question.id === questionId);
    if (state === "running" || !asked?.given || asked.answer) return {};
    if (asked.question.kind === "short" && !selfRating) throw new LessonChangedError("A short answer needs the learner's own rating.");
    await recordQuestionAnswer(tx, learnerId, { quizId: null, interviewId: id, lessonId: asked.lessonId, question: asked.question, response: asked.given, selfRating, at: givenAtOf(row, questionId), comparedAt: now });
    return {};
  });
}

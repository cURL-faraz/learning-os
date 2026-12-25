import { and, desc, eq, isNull } from "drizzle-orm";
import type { LearnerDay } from "@/days";
import { getDb, interview, learner } from "@/db";
import { FEWEST, readBank, type Bank, type ReadLessons } from "./bank";
import type { AskedQuestion } from "./file";
import { stateOf } from "./interview";
import { getShelf, type Shelf } from "./shelf";

export const interviewMinutes = [10, 20] as const;
export type InterviewMinutes = (typeof interviewMinutes)[number];
/** Two minutes for each question. */
const mostIn = (minutes: number) => minutes / 2;

export type InterviewOffer =
  | { kind: "ready"; /** How many it would have. */ questions: Record<InterviewMinutes, number> }
  | ({ kind: "too-few"; ready: number } & Pick<Bank, "isLeftOut" | "next">);

export async function getInterviewOffer(learnerId: string, readLessons: ReadLessons, day: LearnerDay, now = new Date(), shelf?: Shelf): Promise<InterviewOffer> {
  const { questions: { length }, isLeftOut, next } = await readBank(shelf ?? (await getShelf(learnerId)), readLessons, day, now);
  if (length < FEWEST) return { kind: "too-few", ready: length, isLeftOut, next };
  return { kind: "ready", questions: { 10: Math.min(length, mostIn(10)), 20: Math.min(length, mostIn(20)) } };
}

/** Starts one and gives its id, or that of the one that is running. Null when there are too few questions. */
export async function startInterview(learnerId: string, minutes: InterviewMinutes, readLessons: ReadLessons, day: LearnerDay, now = new Date()): Promise<string | null> {
  const db = await getDb();
  const { questions } = await readBank(await getShelf(learnerId), readLessons, day, now);
  // Interviews ask for words, so short questions come first.
  const isShort = ({ question }: AskedQuestion) => question.kind === "short";
  const chosen = [...questions.filter(isShort), ...questions.filter((one) => !isShort(one))].slice(0, mostIn(minutes));
  return db.transaction(async (tx) => {
    // Two tabs at once wait for each other here.
    await tx.select({ id: learner.id }).from(learner).where(eq(learner.id, learnerId)).for("no key update");
    const rows = await tx.select().from(interview).where(and(eq(interview.learnerId, learnerId), isNull(interview.endedAt))).orderBy(desc(interview.beganAt));
    const running = rows.find((row) => stateOf(row, now) === "running");
    if (running) return running.id;
    if (chosen.length < FEWEST) return null;
    const [made] = await tx.insert(interview).values({ learnerId, minutes, questions: chosen, beganAt: now }).returning({ id: interview.id });
    return made?.id ?? null;
  });
}

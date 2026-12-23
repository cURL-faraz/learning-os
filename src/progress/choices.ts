import { eq } from "drizzle-orm";
import type { RoadmapNode } from "@/content";
import { getDb, learnerChoice } from "@/db";

/** How much time the learner can say they have, in minutes. */
export const timeChoices = [10, 25, 50, 90] as const;
export type TimeChoice = (typeof timeChoices)[number];
export type Depth = RoadmapNode["depth"];

export interface Choices {
  /** Null until the learner has said how much time they have on this day. */
  minutes: TimeChoice | null;
  depth: Depth;
}

export async function getChoices(learnerId: string, day: string): Promise<Choices> {
  const db = await getDb();
  const [row] = await db.select().from(learnerChoice).where(eq(learnerChoice.learnerId, learnerId));
  const minutes = row?.minutesDay === day ? timeChoices.find((choice) => choice === row.minutes) : undefined;
  return { minutes: minutes ?? null, depth: row?.depth ?? "job-ready" };
}

/** Remembered for this local day only. */
export async function chooseTime(learnerId: string, day: string, minutes: TimeChoice): Promise<void> {
  await save(learnerId, { minutes, minutesDay: day });
}

export async function chooseDepth(learnerId: string, depth: Depth): Promise<void> {
  await save(learnerId, { depth });
}

async function save(learnerId: string, choice: Partial<typeof learnerChoice.$inferInsert>): Promise<void> {
  const db = await getDb();
  await db
    .insert(learnerChoice)
    .values({ learnerId, ...choice })
    .onConflictDoUpdate({ target: learnerChoice.learnerId, set: choice });
}

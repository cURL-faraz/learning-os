import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, syncRun, syncState } from "@/db";

export type Kind = "notes" | "due" | "answers" | "quizzes";
type State = Omit<typeof syncState.$inferSelect, "files"> & { files: ReadonlyMap<string, string> | null };
type Change = Partial<Pick<State, "files" | "checkedAt" | "writtenAt" | "failure" | "retryAt">>;

const filesSchema = z.array(z.tuple([z.string(), z.string()]));
const only = (learnerId: string, kind: Kind, repository: string) =>
  and(eq(syncState.learnerId, learnerId), eq(syncState.kind, kind), eq(syncState.repository, repository));

export async function getState(learnerId: string, kind: Kind, repository: string): Promise<State | null> {
  const db = await getDb();
  const [row] = await db.select().from(syncState).where(only(learnerId, kind, repository));
  if (!row) return null;
  const files = filesSchema.safeParse(row.files).data;
  return { ...row, files: files ? new Map(files) : null };
}

export async function saveState(learnerId: string, kind: Kind, repository: string, { files, ...change }: Change): Promise<void> {
  const db = await getDb();
  const values = { ...change, ...(files !== undefined && { files: files && [...files] }) };
  await db
    .insert(syncState)
    .values({ learnerId, kind, repository, ...values })
    .onConflictDoUpdate({ target: [syncState.learnerId, syncState.kind, syncState.repository], set: values });
}

/** Stands for "is being checked". A check that ended early leaves it, and is made again. */
const underway = new Date(0);
export const beginCheck = (learnerId: string, kind: Kind, repository: string) => saveState(learnerId, kind, repository, { checkedAt: underway });

/** Counts only when nobody asked for another check since it began. */
export async function endCheck(learnerId: string, kind: Kind, repository: string, checkedAt: Date): Promise<void> {
  const db = await getDb();
  await db.update(syncState).set({ checkedAt }).where(and(only(learnerId, kind, repository), eq(syncState.checkedAt, underway)));
}

// Who may sync now. What is asked is stored before anyone tries to become the holder, and the holder only
// stops when nothing was asked since it began. So nothing that is asked is missed by both.

const HELD_MS = 120_000;
const heldUntil = () => sql`now() + ${`${HELD_MS} milliseconds`}::interval`;
const heldBy = (learnerId: string, holder: string) => and(eq(syncRun.learnerId, learnerId), eq(syncRun.holder, holder));

/** Urgent when someone waits for it. Asking once more without hurry does not take that back. */
export async function askForRun(learnerId: string, isUrgent = false): Promise<void> {
  const db = await getDb();
  const asked = { askedAt: sql`now()`, ...(isUrgent && { isUrgent }) };
  await db.insert(syncRun).values({ learnerId, ...asked }).onConflictDoUpdate({ target: syncRun.learnerId, set: asked });
}

/** Right before a run that does all that was asked until then. */
export async function noteBegun(learnerId: string, holder: string, askedAt: string): Promise<void> {
  const db = await getDb();
  await db.update(syncRun).set({ isUrgent: false }).where(and(heldBy(learnerId, holder), lte(syncRun.askedAt, sql`${askedAt}::timestamptz`)));
}

/** Null when another instance is at it. */
export async function becomeHolder(learnerId: string): Promise<string | null> {
  const holder = randomUUID();
  const db = await getDb();
  const isFree = or(isNull(syncRun.holder), lt(syncRun.heldUntil, sql`now()`));
  const taken = await db.update(syncRun).set({ holder, heldUntil: heldUntil() }).where(and(eq(syncRun.learnerId, learnerId), isFree)).returning({ holder: syncRun.holder });
  return taken.length ? holder : null;
}

/** Stays the holder, and says how long ago something was asked and whether someone waits. Null when another instance took over. */
export async function stayHolder(learnerId: string, holder: string): Promise<{ askedAt: string; quietMs: number; isUrgent: boolean } | null> {
  const db = await getDb();
  const [row] = await db
    .update(syncRun)
    .set({ heldUntil: heldUntil() })
    .where(heldBy(learnerId, holder))
    // As text: a Date would lose the microseconds, and with them which of two moments came first.
    .returning({ askedAt: sql<string>`${syncRun.askedAt}::text`, quietMs: sql<string>`extract(epoch from now() - ${syncRun.askedAt}) * 1000`, isUrgent: syncRun.isUrgent });
  return row ? { ...row, quietMs: Number(row.quietMs) } : null;
}

/** False when something was asked after `askedAt`: then there is more to do. */
export async function stopHolding(learnerId: string, holder: string, askedAt?: string): Promise<boolean> {
  const db = await getDb();
  const isAll = askedAt === undefined ? undefined : lte(syncRun.askedAt, sql`${askedAt}::timestamptz`);
  const stopped = await db.update(syncRun).set({ holder: null, heldUntil: null }).where(and(heldBy(learnerId, holder), isAll)).returning({ id: syncRun.learnerId });
  return stopped.length > 0;
}

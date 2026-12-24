import { and, eq, lte, sql } from "drizzle-orm";
import { cache } from "react";
import { z } from "zod";
import { getDb, vaultSnapshot } from "@/db";
import { getEnv, type VaultSettings } from "@/env";
import { folderSource } from "./folder-source";
import { githubSource } from "./github-source";
import { ContentSourceError, type Problem } from "./problems";
import type { Lesson, Roadmap } from "./schemas";
import { unreadableReasons, type ContentSource, type Snapshot } from "./snapshot";
import { parseJson } from "./json";
import { parseVault, type Board, type Vault } from "./vault";

// ADR 7. The last good snapshot is a row in the database, shared by every server instance. Each
// instance keeps the parsed vault in memory and compares its version with that row on every request.

export interface ContentStatus {
  /** Commit on GitHub, or a hash of the folder's files. */
  version: string;
  refreshedAt: Date;
  /** Why the last refresh failed. The content shown is then from `refreshedAt`. */
  failure: string | null;
  problems: readonly Problem[];
  /** At least one roadmap has a mistake that keeps it out of `getRoadmaps`. */
  hasBrokenRoadmap: boolean;
}

interface Current {
  vault: Vault;
  status: ContentStatus;
}

const shared = globalThis as typeof globalThis & {
  learningOsVault?: { source: string; snapshot: Snapshot; vault: Vault };
};

function openSource(settings: VaultSettings): ContentSource {
  return settings.kind === "folder" ? folderSource(settings.folder) : githubSource(settings);
}

async function loadCurrent(): Promise<Current | null> {
  const settings = getEnv().vault;
  if (!settings) return null;
  const source = openSource(settings);
  let row = await readRow(source.name);
  // A folder can change while the app is off, so it is read again at every start.
  const isStart = settings.kind === "folder" && shared.learningOsVault?.source !== source.name;
  if (!row || isStart || !(await isLoaded(source.name, row.version))) {
    await refresh(source);
    row = await readRow(source.name);
    if (row) await isLoaded(source.name, row.version);
  }
  const memory = shared.learningOsVault;
  if (!row || memory?.source !== source.name) throw new ContentSourceError(`The ${source.name} has not been read yet.`);
  const { vault } = memory;
  const { refreshedAt, failure } = row;
  return { vault, status: { version: vault.version, refreshedAt, failure, problems: vault.problems, hasBrokenRoadmap: vault.hasBrokenRoadmap } };
}

/** Makes sure this instance has the stored snapshot in memory. False when there is none it can use. */
async function isLoaded(source: string, version: string): Promise<boolean> {
  const memory = shared.learningOsVault;
  if (memory?.source === source && memory.snapshot.version === version) return true;
  const snapshot = await readSnapshot(source);
  if (snapshot) shared.learningOsVault = { source, snapshot, vault: parseVault(snapshot) };
  return Boolean(snapshot);
}

/** One page works with one version of the vault, even if a refresh lands halfway. */
const currentForRequest = cache(loadCurrent);

async function refresh(source: ContentSource): Promise<void> {
  const db = await getDb();
  const attemptedAt = new Date();
  const memory = shared.learningOsVault;
  const previous = memory?.source === source.name ? memory.snapshot : await readSnapshot(source.name);

  let snapshot: Snapshot;
  try {
    snapshot = await source.read(previous);
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
    console.error("Refreshing the vault failed:", error.message);
    if (!previous) throw error;
    await db
      .update(vaultSnapshot)
      .set({ attemptedAt, failure: error.message })
      .where(and(eq(vaultSnapshot.source, source.name), lte(vaultSnapshot.attemptedAt, attemptedAt)));
    return;
  }
  // Before it replaces the last good snapshot, so that nothing which cannot be parsed is ever stored.
  const vault = parseVault(snapshot);
  const { version } = snapshot;
  const row = { version, files: writeFiles(snapshot), refreshedAt: attemptedAt };
  const { attemptedAt: lastAttempt, failure } = vaultSnapshot;
  await db
    .insert(vaultSnapshot)
    .values({ source: source.name, ...row, attemptedAt, failure: null })
    .onConflictDoUpdate({
      target: vaultSnapshot.source,
      // Refreshes can overlap. Of two good ones the later start wins. One that failed meanwhile does
      // not undo this one, but its failure stays visible: there may be something newer to read.
      set: {
        ...row,
        attemptedAt: sql`greatest(${lastAttempt}, excluded.attempted_at)`,
        failure: sql`case when ${lastAttempt} > excluded.attempted_at then ${failure} end`,
      },
      setWhere: lte(vaultSnapshot.refreshedAt, attemptedAt),
    });
  shared.learningOsVault = { source: source.name, snapshot, vault };
}

async function readRow(source: string) {
  const db = await getDb();
  const { version, refreshedAt, failure } = vaultSnapshot;
  const rows = await db
    .select({ version, refreshedAt, failure })
    .from(vaultSnapshot)
    .where(eq(vaultSnapshot.source, source));
  return rows[0];
}

const storedSchema = z.object({
  files: z.array(z.tuple([z.string(), z.string()])),
  unreadable: z.array(z.tuple([z.string(), z.enum(unreadableReasons)])),
  ignored: z.array(z.string()),
  notes: z.array(z.tuple([z.string(), z.string()])),
  unreadNotes: z.array(z.string()),
});

function writeFiles({ files, unreadable, ignored, notes, unreadNotes }: Snapshot): string {
  const stored: z.input<typeof storedSchema> = {
    files: [...files],
    unreadable: [...unreadable],
    ignored: [...ignored],
    notes: [...notes],
    unreadNotes: [...unreadNotes],
  };
  return JSON.stringify(stored);
}

/** Undefined when there is none, or when an earlier version of the app stored it in another shape. */
async function readSnapshot(source: string): Promise<Snapshot | undefined> {
  const db = await getDb();
  const { version, files } = vaultSnapshot;
  const [row] = await db.select({ version, files }).from(vaultSnapshot).where(eq(vaultSnapshot.source, source));
  const stored = storedSchema.safeParse(row && parseJson(row.files)).data;
  return (
    row &&
    stored && {
      version: row.version,
      files: new Map(stored.files),
      unreadable: new Map(stored.unreadable),
      ignored: stored.ignored,
      notes: new Map(stored.notes),
      unreadNotes: stored.unreadNotes,
    }
  );
}

/**
 * Every readable roadmap. Broken ones are in the status; if all are broken this throws. Without a
 * vault there are none, and `getContentStatus` gives null.
 */
export async function getRoadmaps(): Promise<Roadmap[]> {
  return (await currentForRequest())?.vault.roadmaps() ?? [];
}

export async function getRoadmap(id: string): Promise<Roadmap | undefined> {
  return (await currentForRequest())?.vault.roadmap(id);
}

export async function getLesson(id: string): Promise<Lesson | undefined> {
  return (await currentForRequest())?.vault.lesson(id);
}

export async function getBoard(id: string): Promise<Board | undefined> {
  return (await currentForRequest())?.vault.board(id);
}

/** What the learner wrote in `Notes/Mine/` of the vault: path to text, and the files that could not be taken over. */
export async function getVaultNotes(): Promise<{ notes: ReadonlyMap<string, string>; unread: readonly string[] }> {
  if (!(await currentForRequest())) return { notes: new Map(), unread: [] };
  const { notes, unreadNotes } = shared.learningOsVault?.snapshot ?? {};
  return { notes: notes ?? new Map<string, string>(), unread: unreadNotes ?? [] };
}

/**
 * The vault as it is stored now, not as it was when this request began. For work that goes on after a
 * response. Null when no vault is connected.
 */
export const getLatestVault = async (): Promise<Pick<Vault, "lesson" | "roadmaps" | "hasBrokenRoadmap"> | null> => (await loadCurrent())?.vault ?? null;

/** Null when no vault is connected. */
export async function getContentStatus(): Promise<ContentStatus | null> {
  return (await currentForRequest())?.status ?? null;
}

/**
 * Reads the vault again now. If that fails, the last good content stays and `failure` says why.
 * Null when no vault is connected.
 */
export async function refreshContent(): Promise<ContentStatus | null> {
  const { vault } = getEnv();
  if (!vault) return null;
  await refresh(openSource(vault));
  return (await loadCurrent())?.status ?? null;
}

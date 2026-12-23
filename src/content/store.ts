import { and, eq, lte } from "drizzle-orm";
import { cache } from "react";
import { getDb, vaultSnapshot } from "@/db";
import { getEnv, type VaultSettings } from "@/env";
import { folderSource } from "./folder-source";
import { githubSource } from "./github-source";
import { ContentSourceError, type Problem } from "./problems";
import type { Lesson, Roadmap } from "./schemas";
import type { ContentSource, Snapshot } from "./snapshot";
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
  if (!row || isStart) {
    await refresh(source);
    row = await readRow(source.name);
  }
  if (!row) throw new ContentSourceError(`The ${source.name} has not been read yet.`);

  let memory = shared.learningOsVault;
  if (memory?.source !== source.name || memory.snapshot.version !== row.version) {
    const snapshot = await readSnapshot(source.name);
    if (!snapshot) throw new ContentSourceError(`The ${source.name} has not been read yet.`);
    memory = { source: source.name, snapshot, vault: parseVault(snapshot) };
    shared.learningOsVault = memory;
  }
  const { vault } = memory;
  const { refreshedAt, failure } = row;
  return { vault, status: { version: vault.version, refreshedAt, failure, problems: vault.problems } };
}

/** One page works with one version of the vault, even if a refresh lands halfway. */
const currentForRequest = cache(loadCurrent);

async function refresh(source: ContentSource): Promise<void> {
  const db = await getDb();
  const attemptedAt = new Date();
  const memory = shared.learningOsVault;
  const previous = memory?.source === source.name ? memory.snapshot : await readSnapshot(source.name);
  const notNewer = lte(vaultSnapshot.attemptedAt, attemptedAt);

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
      .where(and(eq(vaultSnapshot.source, source.name), notNewer));
    return;
  }
  const row = {
    version: snapshot.version,
    files: JSON.stringify([...snapshot.files]),
    refreshedAt: attemptedAt,
    attemptedAt,
    failure: null,
  };
  await db
    .insert(vaultSnapshot)
    .values({ source: source.name, ...row })
    .onConflictDoUpdate({ target: vaultSnapshot.source, set: row, setWhere: notNewer });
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

async function readSnapshot(source: string): Promise<Snapshot | undefined> {
  const db = await getDb();
  const { version, files } = vaultSnapshot;
  const [row] = await db.select({ version, files }).from(vaultSnapshot).where(eq(vaultSnapshot.source, source));
  return row && { version: row.version, files: new Map(JSON.parse(row.files) as [string, string][]) };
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

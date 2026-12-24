import { after } from "next/server";
import { findLearnerId } from "@/auth";
import { ContentError, ContentSourceError, getLatestVault, type ForeignPush, type Lesson } from "@/content";
import { getEnv } from "@/env";
import { getNoteFiles } from "@/notes";
import { getProgress, getReview } from "@/progress";
import { getAllQuestions, takeAnswer } from "@/questions";
import { maxAnswerBytes, readAnswerFile, refOf, taken } from "./answer-file";
import { dueText, makeDue, saysTheSame } from "./due";
import { blobHash, openRepository, SyncError, type FileToWrite } from "./repository";
import { askForRun, becomeHolder, beginCheck, endCheck, getState, saveState, stayHolder, stopHolding, type Kind } from "./state";

/** Even when nothing seems to have changed, the repositories are looked at again after this time. */
const LOOK_AGAIN_MS = 15 * 60_000;
const RETRY_MS = 60_000;
/** More than this in one go is left for the next. */
const MAX_NEW_ANSWERS = 50;
const EXCHANGE_BRANCH = "main";

const isRecent = (moment: Date | null | undefined) => Boolean(moment && Date.now() - moment.getTime() < LOOK_AGAIN_MS);

/** Does one part, unless it failed just now, and remembers how it went. One part that fails leaves the others alone. */
async function attempt(learnerId: string, kind: Kind, repository: string, work: () => Promise<void>): Promise<void> {
  const state = await getState(learnerId, kind, repository);
  if (state?.retryAt && state.retryAt > new Date()) return;
  try {
    await work();
    if (state?.failure) await saveState(learnerId, kind, repository, { failure: null, retryAt: null });
  } catch (error) {
    const isKnown = error instanceof SyncError || error instanceof ContentSourceError;
    // Anything else may quote what the learner wrote, so only its kind is told.
    const failure = isKnown ? error.message : "Something went wrong in the app.";
    console.error(`Syncing the ${kind} failed:`, isKnown ? failure : error instanceof Error ? error.name : "unknown error");
    const retryAt = (error instanceof SyncError ? error.retryAt : undefined) ?? new Date(Date.now() + RETRY_MS);
    await saveState(learnerId, kind, repository, { failure, retryAt, checkedAt: null });
  }
}

/** Writes what differs from what was written last. Without a difference GitHub is not asked, unless that was long ago. */
async function writeFiles(learnerId: string, kind: "notes" | "due", options: Parameters<typeof openRepository>[0], message: string, files: (FileToWrite & { hash: string })[]) {
  const { repository } = options;
  const state = await getState(learnerId, kind, repository);
  if (isRecent(state?.checkedAt) && files.every(({ path, hash }) => state?.files?.get(path) === hash)) return;
  const checkedAt = new Date();
  const { hasWritten } = await openRepository(options).write(files, message);
  await saveState(learnerId, kind, repository, { files: new Map(files.map(({ path, hash }) => [path, hash])), checkedAt, ...(hasWritten && { writtenAt: new Date() }) });
}

/** Takes in every answer that is new or was corrected. */
async function readAnswers(learnerId: string, repository: string, token: string): Promise<void> {
  const state = await getState(learnerId, "answers", repository);
  if (isRecent(state?.checkedAt)) return;
  const checkedAt = new Date();
  await beginCheck(learnerId, "answers", repository);
  const exchange = openRepository({ target: "exchange", repository, branch: EXCHANGE_BRANCH, token });
  const { tree } = await exchange.head();
  const entries = (await exchange.list(tree)).filter(({ path, isFolder }) => path.startsWith("questions/") && !isFolder && !/(^|\/)\.[^/]*$/.test(path));
  // By path the hash, a space, and "taken" or why not.
  const known = new Map<string, string>();
  let left = MAX_NEW_ANSWERS;
  // The names start with the day, so that a later answer to the same question comes last.
  for (const { path, sha, size, isFile } of entries.sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const before = state?.files?.get(path);
    if (before?.startsWith(`${sha} `)) {
      known.set(path, before);
      continue;
    }
    if (left-- <= 0) continue;
    const ref = isFile ? refOf(path) : null;
    let result: string = taken;
    if (!ref) result = "It is not named questions/YYYY-MM-DD-<ref>.yaml";
    else if (size > maxAnswerBytes) result = "It is larger than 16 KB";
    else {
      const file = readAnswerFile(ref, await exchange.download(sha));
      const outcome = file.ok ? await takeAnswer(learnerId, file.content) : file;
      if (!outcome.ok) result = outcome.reason;
    }
    known.set(path, `${sha} ${result}`);
  }
  await saveState(learnerId, "answers", repository, { files: known });
  if (left >= 0) await endCheck(learnerId, "answers", repository, checkedAt);
}

/** Everything once. What there is to write follows from what is stored, never from who asked. */
async function runOnce(learnerId: string): Promise<void> {
  const { sync, vault: source, BETTER_AUTH_URL } = getEnv();
  if (!sync) return;
  const { exchange, token } = sync;
  if (exchange) await attempt(learnerId, "answers", exchange, () => readAnswers(learnerId, exchange, token));

  // Read once for all, so that every file is made from one version of the vault.
  let opened: ReturnType<typeof getLatestVault> | undefined;
  const openVault = () => (opened ??= getLatestVault());
  const broken = new Set<string>();
  /** Throws when the vault cannot be read: with no lessons, every file would lose its lesson's part. */
  const readLessons = async (ids: Iterable<string>) => {
    const vault = await openVault();
    const lessons = new Map<string, Lesson>();
    for (const id of new Set(ids)) {
      try {
        const lesson = vault?.lesson(id);
        if (lesson) lessons.set(id, lesson);
      } catch (error) {
        if (!(error instanceof ContentError)) throw error;
        broken.add(id);
      }
    }
    return lessons;
  };

  if (source?.kind === "github") {
    const { repository, branch } = source;
    await attempt(learnerId, "notes", repository, async () => {
      const sheets = await getNoteFiles(learnerId, readLessons, BETTER_AUTH_URL);
      // A lesson with a mistake in it can't be read for now. Its file stays as it was.
      const files = sheets.filter(({ name }) => !broken.has(name.replace(/\.md$/, ""))).map(({ name, text }) => ({ path: `Notes/Auto/${name}`, text, hash: blobHash(text) }));
      await writeFiles(learnerId, "notes", { target: "vault", repository, branch, token }, "Update the cheat sheets", files);
    });
  }
  if (exchange) {
    await attempt(learnerId, "due", exchange, async () => {
      const progress = await getProgress(learnerId, []);
      const questions = await getAllQuestions(learnerId, readLessons);
      const lessons = await readLessons([...progress.keys(), ...questions.map(({ lessonId }) => lessonId)]);
      const doneLessons = new Set([...progress].flatMap(([id, { status }]) => (status === "done" ? id : [])));
      const review = await getReview(learnerId, [...lessons.values()]);
      const due = makeDue({ roadmaps: (await openVault())?.roadmaps() ?? [], lessons, doneLessons, review, questions });
      const file = { path: "due.json", text: dueText(due, new Date()), hash: blobHash(JSON.stringify(due)), isSame: (current: string) => saysTheSame(due, current) };
      await writeFiles(learnerId, "due", { target: "exchange", repository: exchange, branch: EXCHANGE_BRANCH, token }, "Update what is due", [file]);
    });
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Pace {
  /** Waits until nothing was asked for this long, so that writing in a field is not a commit per word. */
  quietMs: number;
  /** But never longer than this. */
  longestMs: number;
  /** After this, what is left is for the next chance. */
  stopMs: number;
}
const usualPace: Pace = { quietMs: 10_000, longestMs: 60_000, stopMs: 150_000 };

/** Brings both repositories up to date. At most one instance does so at a time; it also does what others ask meanwhile. */
export async function sync(learnerId: string, pace: Partial<Pace> = {}): Promise<void> {
  if (!getEnv().sync) return;
  const { quietMs, longestMs, stopMs } = { ...usualPace, ...pace };
  await askForRun(learnerId);
  const holder = await becomeHolder(learnerId);
  if (!holder) return;
  const begun = Date.now();
  try {
    for (;;) {
      const waited = Date.now();
      let asked = await stayHolder(learnerId, holder);
      while (asked && asked.quietMs < quietMs && Date.now() - waited < longestMs) {
        await wait(Math.min(quietMs - asked.quietMs, longestMs));
        asked = await stayHolder(learnerId, holder);
      }
      if (!asked) return;
      await runOnce(learnerId);
      if (await stopHolding(learnerId, holder, asked.askedAt)) return;
      if (Date.now() - begun > stopMs) return;
    }
  } finally {
    await stopHolding(learnerId, holder);
  }
}

/**
 * Call it where the learner changed something or looks at something: it costs the response nothing. If
 * the server stops before it is done, the next call finds the same differences.
 */
export function syncSoon(learnerId: string, pace?: Partial<Pace>): void {
  if (!getEnv().sync) return;
  after(async () => {
    try {
      await sync(learnerId, pace);
    } catch (error) {
      console.error("Syncing failed:", error instanceof Error ? error.name : "unknown error");
    }
  });
}

/** GitHub can name the commit before for a moment after a push. */
const afterPush = { quietMs: 2_000 };

/** The vault was read again, so the files made from it may differ. */
export async function syncAfterRefresh(): Promise<void> {
  if (!getEnv().sync) return;
  const learnerId = await findLearnerId();
  if (learnerId) syncSoon(learnerId, afterPush);
}

/** A signed push to a repository that is not the vault. Null when it is not the exchange either. */
export async function takeExchangePush({ repository, ref, paths }: ForeignPush): Promise<Response | null> {
  const exchange = getEnv().sync?.exchange;
  if (exchange?.toLowerCase() !== repository) return null;
  // The app's own commit only touches due.json. It has nothing to read, and must not start another one.
  const isForUs = ref === `refs/heads/${EXCHANGE_BRANCH}` && (!paths.length || paths.some((path) => path.startsWith("questions/")));
  const learnerId = isForUs ? await findLearnerId() : null;
  if (!learnerId || !exchange) return Response.json({ accepted: false });
  // Stored, so that the answers are read at the next chance even if this instance stops now.
  await saveState(learnerId, "answers", exchange, { checkedAt: null });
  syncSoon(learnerId, afterPush);
  return Response.json({ accepted: true });
}

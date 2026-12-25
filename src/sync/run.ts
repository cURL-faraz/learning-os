import { after } from "next/server";
import { findLearnerId } from "@/auth";
import { ContentError, ContentSourceError, getLatestVault, type ForeignPush, type Lesson } from "@/content";
import { dayIn } from "@/days";
import { getEnv } from "@/env";
import { getNoteFiles } from "@/notes";
import { getProgress, getReview } from "@/progress";
import { getAllQuestions, takeAnswer } from "@/questions";
import { maxAnswerBytes, readAnswerFile, refOf, taken } from "./answer-file";
import { dueText, makeDue, readDue, saysTheSame } from "./due";
import { blobHash, LostHoldError, openRepository, SyncError, type Entry, type FileToWrite } from "./repository";
import { askForRun, becomeHolder, beginCheck, endCheck, getState, saveState, stayHolder, stopHolding, type Kind } from "./state";

/** Even when nothing seems to have changed, the repositories are looked at again after this time. */
const LOOK_AGAIN_MS = 15 * 60_000;
const RETRY_MS = 60_000;
/** More than this in one go is left for the next. */
const MAX_NEW_ANSWERS = 50;
/** After so many files in a row that GitHub does not give, it is not about the files. */
const MAX_NOT_GIVEN = 3;
const EXCHANGE_BRANCH = "main";
/** In the place of the hash of a file that has to be tried again. */
const unknownHash = "?";

const isRecent = (moment: Date | null | undefined) => Boolean(moment && Date.now() - moment.getTime() < LOOK_AGAIN_MS);

/** Does one part, unless it failed just now, and remembers how it went. One part that fails leaves the others alone. */
async function attempt(learnerId: string, kind: Kind, repository: string, work: () => Promise<void>): Promise<void> {
  const state = await getState(learnerId, kind, repository);
  if (state?.retryAt && state.retryAt > new Date()) return;
  try {
    await work();
    if (state?.failure) await saveState(learnerId, kind, repository, { failure: null, retryAt: null });
  } catch (error) {
    if (error instanceof LostHoldError) throw error;
    const isKnown = error instanceof SyncError || error instanceof ContentSourceError;
    // Anything else may quote what the learner wrote, so only its kind is told.
    const failure = isKnown ? error.message : "Something went wrong in the app.";
    console.error(`Syncing the ${kind} failed:`, isKnown ? failure : error instanceof Error ? error.name : "unknown error");
    const retryAt = (error instanceof SyncError ? error.retryAt : undefined) ?? new Date(Date.now() + RETRY_MS);
    await saveState(learnerId, kind, repository, { failure, retryAt, checkedAt: null });
  }
}

/** `known` tells one content from another: a hash, or all it says. */
type Written = FileToWrite & { known: string };
const messages = { notes: "Update the cheat sheets", due: "Update what is due" };

/** Writes what differs from what was written last. Without a difference GitHub is not asked, unless that was long ago. */
async function writeFiles(learnerId: string, kind: "notes" | "due", options: Parameters<typeof openRepository>[0], files: Written[], holder: string) {
  const { repository } = options;
  const state = await getState(learnerId, kind, repository);
  if (isRecent(state?.checkedAt) && files.every(({ path, known }) => state?.files?.get(path) === known)) return;
  const checkedAt = new Date();
  const { hasWritten } = await openRepository(options).write(files, messages[kind], async () => (await stayHolder(learnerId, holder)) !== null);
  await saveState(learnerId, kind, repository, { files: new Map(files.map(({ path, known }) => [path, known])), checkedAt, ...(hasWritten && { writtenAt: new Date() }) });
}

/** Takes in every answer that is new or was corrected. */
async function readAnswers(learnerId: string, repository: string, token: string, holder: string): Promise<void> {
  const state = await getState(learnerId, "answers", repository);
  if (isRecent(state?.checkedAt)) return;
  const checkedAt = new Date();
  await beginCheck(learnerId, "answers", repository);
  const exchange = openRepository({ target: "exchange", repository, branch: EXCHANGE_BRANCH, token });
  const { tree } = await exchange.head();
  const entries = (await exchange.list(tree)).filter(({ path, isFolder }) => path.startsWith("questions/") && !isFolder && !/(^|\/)\.[^/]*$/.test(path));
  // By path the hash, a space, and "taken" or why not. What went wrong in the app has no hash: it is tried again.
  const known = new Map<string, string>();
  const isKnown = (path: string, sha: string) => state?.files?.get(path)?.startsWith(`${sha} `);
  for (const { path, sha } of entries) if (isKnown(path, sha)) known.set(path, state?.files?.get(path) ?? "");
  const wasTaken = (path: string) => known.get(path)?.endsWith(` ${taken}`);
  // New ones first, so that those which keep going wrong are never in their way.
  const rank = ({ path }: { path: string }) => (state?.files?.get(path)?.startsWith(`${unknownHash} `) ? 1 : 0);
  const waiting = entries.filter(({ path, sha }) => !isKnown(path, sha)).sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1));

  // An old run must not put an older answer in place of a newer one, or forget what a newer run knows.
  const mustHold = async () => {
    if (!(await stayHolder(learnerId, holder))) throw new LostHoldError();
  };

  const takeIn = async ({ path, sha, size, isFile }: Entry): Promise<string> => {
    const ref = isFile ? refOf(path) : null;
    if (!ref) return "It is not named questions/YYYY-MM-DD-<ref>.yaml";
    if (size > maxAnswerBytes) return "It is larger than 16 KB";
    const file = readAnswerFile(ref, await exchange.download(sha));
    if (!file.ok) return file.reason;
    // The names start with the day. An older answer that is corrected later never replaces a newer one.
    if (entries.some((other) => other.path > path && refOf(other.path) === ref && wasTaken(other.path))) return taken;
    await mustHold();
    const outcome = await takeAnswer(learnerId, file.content);
    return outcome.ok ? taken : outcome.reason;
  };
  let notGiven = 0;
  let failure: SyncError | undefined;
  for (const entry of waiting.slice(0, MAX_NEW_ANSWERS)) {
    try {
      known.set(entry.path, `${entry.sha} ${await takeIn(entry)}`);
      notGiven = 0;
    } catch (error) {
      if (error instanceof LostHoldError) throw error;
      if (error instanceof SyncError) {
        if (error.status !== undefined) known.set(entry.path, `${unknownHash} GitHub did not give it. The app tries again`);
        if (error.status !== undefined && ++notGiven < MAX_NOT_GIVEN) continue;
        failure = error;
        break;
      }
      notGiven = 0;
      console.error("Taking in an answer failed:", error instanceof Error ? error.name : "unknown error");
      known.set(entry.path, `${unknownHash} The app could not take it in. It tries again`);
    }
  }
  await mustHold();
  await saveState(learnerId, "answers", repository, { files: known });
  if (failure) throw failure;
  // What is left over is for the next chance.
  if (waiting.length <= MAX_NEW_ANSWERS) await endCheck(learnerId, "answers", repository, checkedAt);
}

/** Without any roadmap every lesson would lose its nodes, so then nothing is said at all. */
function readRoadmaps(vault: Awaited<ReturnType<typeof getLatestVault>>) {
  try {
    return vault?.roadmaps() ?? [];
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    throw new SyncError("No roadmap in the vault can be read. The Roadmap screen says what to correct.");
  }
}

/** Everything once. What there is to write follows from what is stored, never from who asked. */
async function runOnce(learnerId: string, holder: string): Promise<void> {
  const { sync, vault: source, BETTER_AUTH_URL } = getEnv();
  if (!sync) return;
  const { exchange, token } = sync;
  if (exchange) await attempt(learnerId, "answers", exchange, () => readAnswers(learnerId, exchange, token, holder));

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
      const files = sheets.filter(({ name }) => !broken.has(name.replace(/\.md$/, ""))).map(({ name, text }) => ({ path: `Notes/Auto/${name}`, text, known: blobHash(text) }));
      await writeFiles(learnerId, "notes", { target: "vault", repository, branch, token }, files, holder);
    });
  }
  if (exchange) {
    await attempt(learnerId, "due", exchange, async () => {
      const progress = await getProgress(learnerId, []);
      const questions = await getAllQuestions(learnerId, readLessons);
      const lessons = await readLessons([...progress.keys(), ...questions.map(({ lessonId }) => lessonId)]);
      const doneLessons = new Set([...progress].flatMap(([id, { status }]) => (status === "done" ? id : [])));
      // Which day it is does not matter here: what is only due is not weak.
      const { items: review } = await getReview(learnerId, [...lessons.values()], { today: dayIn(undefined)(new Date()), timeZone: undefined });
      const said = (await getState(learnerId, "due", exchange))?.files?.get("due.json");
      const vault = await openVault();
      const hasBrokenRoadmap = vault?.hasBrokenRoadmap ?? false;
      const due = makeDue({ roadmaps: readRoadmaps(vault), lessons, doneLessons, review, questions, broken, hasBrokenRoadmap, previous: said === undefined ? null : readDue(said) });
      const file = { path: "due.json", text: dueText(due, new Date()), known: JSON.stringify(due), isSame: (current: string) => saysTheSame(due, current) };
      await writeFiles(learnerId, "due", { target: "exchange", repository: exchange, branch: EXCHANGE_BRANCH, token }, [file], holder);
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
      await runOnce(learnerId, holder);
      if (await stopHolding(learnerId, holder, asked.askedAt)) return;
      if (Date.now() - begun > stopMs) return;
    }
  } catch (error) {
    if (!(error instanceof LostHoldError)) throw error;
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

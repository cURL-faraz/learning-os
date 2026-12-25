import { after } from "next/server";
import { findLearnerId } from "@/auth";
import { ContentError, ContentSourceError, getLatestVault, type ForeignPush, type Lesson } from "@/content";
import { dayIn } from "@/days";
import { getEnv } from "@/env";
import { getNoteFiles } from "@/notes";
import { getProgress, getReview } from "@/progress";
import { getAllQuestions, takeAnswer } from "@/questions";
import { getQuizQuestions, takeQuiz, withdrawQuizzes } from "@/quiz";
import { answersFolder, quizzesFolder } from "./arrived-file";
import { dueText, makeDue, readDue, saysTheSame } from "./due";
import { blobHash, LostHoldError, openRepository, SyncError, type FileToWrite } from "./repository";
import { openExchange, takeInFiles, type Taker } from "./take-in";
import { askForRun, becomeHolder, beginCheck, getState, noteBegun, saveState, stayHolder, stopHolding, type Kind } from "./state";

/** Even when nothing seems to have changed, the repositories are looked at again after this time. */
const LOOK_AGAIN_MS = 15 * 60_000;
const RETRY_MS = 60_000;
/** Someone who opens the quiz waits for no older look than this. */
const LOOK_FOR_QUIZ_MS = 60_000;
const EXCHANGE_BRANCH = "main";

const isRecent = (moment: Date | null | undefined, ms = LOOK_AGAIN_MS) => Boolean(moment && Date.now() - moment.getTime() < ms);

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

/** Without any roadmap every lesson would lose its nodes, so then nothing is said at all. */
function readRoadmaps(vault: Awaited<ReturnType<typeof getLatestVault>>) {
  try {
    return vault?.roadmaps() ?? [];
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    throw new SyncError("No roadmap in the vault can be read. The Roadmap screen says what to correct.");
  }
}

type Vault = NonNullable<Awaited<ReturnType<typeof getLatestVault>>>;

/** Without the vault nobody can say whether a quiz fits it, so then none is taken in and none is refused. */
async function openForQuizzes(openVault: () => ReturnType<typeof getLatestVault>): Promise<Vault> {
  try {
    const vault = await openVault();
    if (vault) return vault;
  } catch (error) {
    if (!(error instanceof ContentSourceError)) throw error;
  }
  throw new SyncError("The vault could not be read, so the quizzes wait.");
}

/** One with a mistake in it can't be read for now, but it is there. */
const lessonFinder = (vault: Vault) => (id: string) => {
  try {
    return vault.lesson(id) !== undefined;
  } catch (error) {
    if (error instanceof ContentError) return true;
    throw error;
  }
};

/** Everything once. What there is to write follows from what is stored, never from who asked. */
async function runOnce(learnerId: string, holder: string): Promise<void> {
  const { sync, vault: source, BETTER_AUTH_URL } = getEnv();
  if (!sync) return;
  const { exchange, token } = sync;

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

  if (exchange) {
    const { list, download } = openExchange({ target: "exchange", repository: exchange, branch: EXCHANGE_BRANCH, token });
    // Both checks begin before the listing they share. What is pushed after that asks for a check of its own.
    const checkedAt = new Date();
    const isChecking = { answers: false, quizzes: false };
    for (const kind of ["answers", "quizzes"] as const) {
      const state = await getState(learnerId, kind, exchange);
      if (isRecent(state?.checkedAt) || (state?.retryAt && state.retryAt > checkedAt)) continue;
      isChecking[kind] = true;
      await beginCheck(learnerId, kind, exchange);
    }
    let stop: SyncError | undefined;
    const takeIn = async (kind: "answers" | "quizzes", taker: Taker) => {
      if (!isChecking[kind]) return;
      await attempt(learnerId, kind, exchange, async () => {
        if (stop) throw stop;
        try {
          await takeInFiles({ learnerId, holder, repository: exchange, checkedAt, list, download }, kind, taker);
        } catch (error) {
          // A limit, no access or a GitHub that is down stops the other folder too. That it does not have these files says nothing about the others.
          if (error instanceof SyncError && (error.status === undefined || error.status === 403 || error.status >= 500)) stop = error;
          throw error;
        }
      });
    };
    await takeIn("answers", { folder: answersFolder, take: (_, content) => takeAnswer(learnerId, content) });
    await takeIn("quizzes", {
      folder: quizzesFolder,
      take: async (day, content) => takeQuiz(learnerId, day, content, lessonFinder(await openForQuizzes(openVault))),
      withdrawOthers: (days) => withdrawQuizzes(learnerId, days),
    });
  }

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
      const fromQuizzes = (await getQuizQuestions(learnerId)).filter(({ progress }) => progress.isToReview);
      const lessons = await readLessons([...progress.keys(), ...[...questions, ...fromQuizzes].map(({ lessonId }) => lessonId)]);
      const quizQuestions = fromQuizzes.flatMap(({ lessonId, question }) => (lessons.has(lessonId) || broken.has(lessonId) ? question : []));
      const doneLessons = new Set([...progress].flatMap(([id, { status }]) => (status === "done" ? id : [])));
      // Which day it is does not matter here: what is only due is not weak.
      const { items: review } = await getReview(learnerId, [...lessons.values()], { today: dayIn(undefined)(new Date()), timeZone: undefined });
      const said = (await getState(learnerId, "due", exchange))?.files?.get("due.json");
      const vault = await openVault();
      const hasBrokenRoadmap = vault?.hasBrokenRoadmap ?? false;
      const due = makeDue({ roadmaps: readRoadmaps(vault), lessons, doneLessons, review, quizQuestions, questions, broken, hasBrokenRoadmap, previous: said === undefined ? null : readDue(said) });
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
  /** Someone waits for it: the run begins at once, also when another instance is the one that waits for quiet. */
  isUrgent: boolean;
}
const usualPace: Pace = { quietMs: 10_000, longestMs: 60_000, stopMs: 150_000, isUrgent: false };
/** While waiting for quiet, how often to see whether it became urgent. */
const LISTEN_MS = 1_000;

/** Brings both repositories up to date. At most one instance does so at a time; it also does what others ask meanwhile. */
export async function sync(learnerId: string, pace: Partial<Pace> = {}): Promise<void> {
  if (!getEnv().sync) return;
  const { quietMs, longestMs, stopMs, isUrgent } = { ...usualPace, ...pace };
  await askForRun(learnerId, isUrgent);
  const holder = await becomeHolder(learnerId);
  if (!holder) return;
  const begun = Date.now();
  try {
    for (;;) {
      const waited = Date.now();
      let asked = await stayHolder(learnerId, holder);
      while (asked && !asked.isUrgent && asked.quietMs < quietMs && Date.now() - waited < longestMs) {
        await wait(Math.min(quietMs - asked.quietMs, longestMs, LISTEN_MS));
        asked = await stayHolder(learnerId, holder);
      }
      if (!asked) return;
      if (asked.isUrgent) await noteBegun(learnerId, holder, asked.askedAt);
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

export type QuizLook = "no-exchange" | "looked" | "failed" | "still-looking";

/**
 * For the screen of the quiz: looks in the exchange at once, unless that was done a minute ago. It is over when
 * the quizzes were looked at, by this instance or another one. The rest of the run goes on after the response.
 */
export async function lookForQuiz(learnerId: string, longestMs = 15_000): Promise<QuizLook> {
  const exchange = getEnv().sync?.exchange;
  if (!exchange) return "no-exchange";
  const readOutcome = async (): Promise<QuizLook> => {
    const state = await getState(learnerId, "quizzes", exchange);
    if (isRecent(state?.checkedAt, LOOK_FOR_QUIZ_MS)) return "looked";
    return state?.retryAt && state.retryAt > new Date() ? "failed" : "still-looking";
  };
  let outcome = await readOutcome();
  if (outcome !== "still-looking") return outcome;
  await saveState(learnerId, "quizzes", exchange, { checkedAt: null });
  const work = sync(learnerId, { isUrgent: true }).catch((error: unknown) => {
    console.error("Looking for a quiz failed:", error instanceof Error ? error.name : "unknown error");
  });
  after(() => work);
  const begun = Date.now();
  while ((outcome = await readOutcome()) === "still-looking" && Date.now() - begun < longestMs) await wait(250);
  return outcome;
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
  const isNews = (folder: string) => ref === `refs/heads/${EXCHANGE_BRANCH}` && (!paths.length || paths.some((path) => path.startsWith(folder)));
  const kinds = [...(isNews(answersFolder.path) ? ["answers" as const] : []), ...(isNews(quizzesFolder.path) ? ["quizzes" as const] : [])];
  const learnerId = kinds.length ? await findLearnerId() : null;
  if (!learnerId || !exchange) return Response.json({ accepted: false });
  // Stored, so that they are read at the next chance even if this instance stops now.
  for (const kind of kinds) await saveState(learnerId, kind, exchange, { checkedAt: null });
  syncSoon(learnerId, afterPush);
  return Response.json({ accepted: true });
}

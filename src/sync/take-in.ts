import { readArrivedFile, taken, tooLarge, type Folder } from "./arrived-file";
import { LostHoldError, openRepository, SyncError, type Entry, type Repository } from "./repository";
import { beginCheck, endCheck, getState, saveState, stayHolder } from "./state";

/** More than this in one go is left for the next. */
const MAX_NEW = 50;
/** After so many files in a row that GitHub does not give, it is not about the files. */
const MAX_NOT_GIVEN = 3;
/** In the place of the hash of a file that has to be tried again. */
const unknownHash = "?";

/** The files of one folder, and who takes them. */
export interface Taker {
  folder: Folder;
  /** Everything in the content is still to be checked. A reason that is only for now is looked at again. */
  take: (id: string, content: unknown) => Promise<{ ok: true } | { ok: false; reason: string; isForNow?: true }>;
}

interface Exchange {
  learnerId: string;
  holder: string;
  repository: string;
  list: () => Promise<Entry[]>;
  download: Repository["download"];
}

/** Its files are listed once, for all folders. */
export function openExchange(options: Parameters<typeof openRepository>[0]): Pick<Exchange, "list" | "download"> {
  const repository = openRepository(options);
  let listing: Promise<Entry[]> | undefined;
  const list = async () => repository.list((await repository.head()).tree);
  return { list: () => (listing ??= list()), download: repository.download };
}

/** Takes in every file of a folder that is new or was corrected. */
export async function takeInFiles({ learnerId, holder, repository, list, download }: Exchange, kind: "answers" | "quizzes", { folder, take }: Taker): Promise<void> {
  const state = await getState(learnerId, kind, repository);
  const checkedAt = new Date();
  await beginCheck(learnerId, kind, repository);
  const entries = (await list()).filter(({ path, isFolder }) => path.startsWith(folder.path) && !isFolder && !/(^|\/)\.[^/]*$/.test(path));
  // By path the hash, a space, and "taken" or why not. What went wrong in the app has no hash: it is tried again.
  const known = new Map<string, string>();
  const isKnown = (path: string, sha: string) => state?.files?.get(path)?.startsWith(`${sha} `);
  for (const { path, sha } of entries) if (isKnown(path, sha)) known.set(path, state?.files?.get(path) ?? "");
  const wasTaken = (path: string) => known.get(path)?.endsWith(` ${taken}`);
  // New ones first, so that those which keep going wrong are never in their way.
  const rank = ({ path }: { path: string }) => (state?.files?.get(path)?.startsWith(`${unknownHash} `) ? 1 : 0);
  const waiting = entries.filter(({ path, sha }) => !isKnown(path, sha)).sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1));

  // An old run must not put an older file in place of a newer one, or forget what a newer run knows.
  const mustHold = async () => {
    if (!(await stayHolder(learnerId, holder))) throw new LostHoldError();
  };

  /** What became of it, after the hash it is known by. */
  const takeIn = async ({ path, sha, size, isFile }: Entry): Promise<string> => {
    const id = isFile ? folder.idOf(path) : null;
    if (!id) return `${sha} It is not named ${folder.nameShape}`;
    const refusal = tooLarge(folder, size);
    if (refusal) return `${sha} ${refusal}`;
    const file = readArrivedFile(folder, id, await download(sha));
    if (!file.ok) return `${sha} ${file.reason}`;
    // The names start with the day. An older file that is corrected later never replaces a newer one for the same.
    if (entries.some((other) => other.path > path && folder.idOf(other.path) === id && wasTaken(other.path))) return `${sha} ${taken}`;
    await mustHold();
    const outcome = await take(id, file.content);
    if (outcome.ok) return `${sha} ${taken}`;
    return `${outcome.isForNow ? unknownHash : sha} ${outcome.reason}`;
  };
  let notGiven = 0;
  let failure: SyncError | undefined;
  for (const entry of waiting.slice(0, MAX_NEW)) {
    try {
      known.set(entry.path, await takeIn(entry));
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
      console.error(`Taking in one of the ${kind} failed:`, error instanceof Error ? error.name : "unknown error");
      known.set(entry.path, `${unknownHash} The app could not take it in. It tries again`);
    }
  }
  await mustHold();
  await saveState(learnerId, kind, repository, { files: known });
  if (failure) throw failure;
  // What is left over is for the next chance.
  if (waiting.length <= MAX_NEW) await endCheck(learnerId, kind, repository, checkedAt);
}

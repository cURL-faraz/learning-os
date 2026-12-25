import { readArrivedFile, taken, tooLarge, type Folder } from "./arrived-file";
import { LostHoldError, openRepository, SyncError, type Entry, type Repository } from "./repository";
import { endCheck, getState, saveState, stayHolder } from "./state";

/** More than this in one go is left for the next. */
const MAX_NEW = 50;
/** After so many files in a row that GitHub does not give, it is not about the files. */
const MAX_NOT_GIVEN = 3;
/** What became of the files is stored at least this often. A run that ends early then loses little. */
const SAVE_AFTER = 5;
const SAVE_AFTER_MS = 5_000;
/** Before the hash of a file that has to be tried again. */
const again = "?";

/** The files of one folder, and who takes them. */
export interface Taker {
  folder: Folder;
  /** Everything in the content is still to be checked. A reason that is only for now is looked at again. */
  take: (id: string, content: unknown) => Promise<{ ok: true } | { ok: false; reason: string; isForNow?: true }>;
  /** Told of everything there is a file for, once the folder was listed in full. */
  withdrawOthers?: (ids: string[]) => Promise<void>;
}

interface Exchange {
  learnerId: string;
  holder: string;
  repository: string;
  /** The check began then, before the listing. */
  checkedAt: Date;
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

/** Takes in every file of a folder that is new or was corrected. Its check has to be begun before. */
export async function takeInFiles({ learnerId, holder, repository, checkedAt, list, download }: Exchange, kind: "answers" | "quizzes", { folder, take, withdrawOthers }: Taker): Promise<void> {
  const stored = (await getState(learnerId, kind, repository))?.files ?? new Map<string, string>();
  const entries = (await list()).filter(({ path, isFolder }) => path.startsWith(folder.path) && !isFolder && !/(^|\/)\.[^/]*$/.test(path));
  // By path the hash, a space, and "taken" or why not. One that is to be tried again has a sign before the hash.
  // Those are in the order in which they were tried, so that each has its turn.
  const shaOf = new Map(entries.map(({ path, sha }) => [path, sha]));
  const isKnown = (path: string, outcome: string | undefined) => outcome?.startsWith(`${shaOf.get(path) ?? ""} `) ?? false;
  const wasTried = (path: string, outcome: string | undefined) => outcome?.startsWith(`${again}${shaOf.get(path) ?? ""} `) ?? false;
  const known = new Map([...stored].filter(([path, outcome]) => shaOf.has(path) && (isKnown(path, outcome) || wasTried(path, outcome))));
  const wasTaken = (path: string) => known.get(path)?.endsWith(` ${taken}`);
  // New ones first, so that those which keep going wrong are never in their way.
  const turn = new Map([...known.keys()].map((path, index) => [path, index]));
  const byName = (a: string, b: string) => (a < b ? -1 : 1) * (folder.isNewestFirst ? -1 : 1);
  const waiting = entries
    .filter(({ path }) => !isKnown(path, known.get(path)))
    .sort((a, b) => (turn.get(a.path) ?? -1) - (turn.get(b.path) ?? -1) || byName(a.path, b.path));

  // An old run must not put an older file in place of a newer one, or forget what a newer run knows.
  const mustHold = async () => {
    if (!(await stayHolder(learnerId, holder))) throw new LostHoldError();
  };
  let savedAt = Date.now();
  const save = async () => {
    await mustHold();
    await saveState(learnerId, kind, repository, { files: known });
    savedAt = Date.now();
  };
  if (withdrawOthers) {
    // Forgotten first: the same file may come back.
    await save();
    await withdrawOthers(entries.flatMap(({ path }) => folder.idOf(path) ?? []));
  }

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
    return `${outcome.isForNow ? again : ""}${sha} ${outcome.reason}`;
  };
  let notGiven = 0;
  let unsaved = 0;
  let failure: SyncError | undefined;
  const note = (path: string, outcome: string) => {
    known.delete(path);
    known.set(path, outcome);
    unsaved++;
  };
  const tried = waiting.slice(0, MAX_NEW);
  for (const entry of tried) {
    try {
      note(entry.path, await takeIn(entry));
      notGiven = 0;
    } catch (error) {
      if (error instanceof LostHoldError) throw error;
      if (error instanceof SyncError) {
        if (error.status !== undefined) note(entry.path, `${again}${entry.sha} GitHub did not give it. The app tries again`);
        if (error.status === undefined || ++notGiven >= MAX_NOT_GIVEN) {
          failure = error;
          break;
        }
      } else {
        notGiven = 0;
        console.error(`Taking in one of the ${kind} failed:`, error instanceof Error ? error.name : "unknown error");
        note(entry.path, `${again}${entry.sha} The app could not take it in. It tries again`);
      }
    }
    if (unsaved >= SAVE_AFTER || Date.now() - savedAt > SAVE_AFTER_MS) {
      await save();
      unsaved = 0;
    }
  }
  await save();
  if (failure) throw failure;
  // New ones that are left over are for the next chance. The others had theirs, and wait like any that is known.
  if (waiting.slice(tried.length).every(({ path }) => known.has(path))) await endCheck(learnerId, kind, repository, checkedAt);
}

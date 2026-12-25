import { getEnv } from "@/env";
import { taken } from "./arrived-file";
import { getState } from "./state";

export interface SyncStatus {
  /** Null when notes are not written to a vault. */
  notes: { writtenAt: Date | null; isChecked: boolean; failure: string | null } | null;
  /** Null when no exchange is connected. */
  exchange: { failure: string | null; /** Answers and quizzes that were left out. The names come from outside. */ refused: { file: string; reason: string }[] } | null;
}

const longestName = 80;
/** On one line, without signs that cannot be seen or that turn the text around. */
const shownName = (path: string) => {
  const name = path.toWellFormed().replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S} ]/gu, "�");
  return name.length > longestName ? `${name.slice(0, longestName)}…` : name;
};

/** How writing to the two repositories went. It asks only the database. */
export async function getSyncStatus(learnerId: string): Promise<SyncStatus> {
  const { sync, vault } = getEnv();
  const notes = sync && vault?.kind === "github" ? await getState(learnerId, "notes", vault.repository) : undefined;
  const exchange = sync?.exchange;
  const [due, answers, quizzes] = exchange ? await Promise.all((["due", "answers", "quizzes"] as const).map((kind) => getState(learnerId, kind, exchange))) : [];
  return {
    notes: notes === undefined ? null : { writtenAt: notes?.writtenAt ?? null, isChecked: Boolean(notes?.checkedAt), failure: notes?.failure ?? null },
    exchange: exchange
      ? {
          failure: answers?.failure ?? quizzes?.failure ?? due?.failure ?? null,
          refused: [...(answers?.files ?? []), ...(quizzes?.files ?? [])].flatMap(([path, stored]) => {
            const reason = stored.slice(stored.indexOf(" ") + 1);
            return reason === taken ? [] : [{ file: shownName(path), reason }];
          }),
        }
      : null,
  };
}

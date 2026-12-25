import type { SyncStatus as Status } from "@/sync";
import { count } from "@/words";
import { shownMoment } from "../time-zone";

const mostShown = 20;

/** Says when the notes were last written to the vault, or why not. One small line, unless something went wrong. */
export function SyncStatus({ status, unread, timeZone }: { status: Status; unread: readonly string[]; timeZone?: string | undefined }) {
  const { line, details, needsAttention } = describe(status, timeZone);
  const refused = status.exchange?.refused ?? [];
  const quizzes = refused.filter(({ file }) => file.startsWith("quizzes/")).length;
  const answers = refused.length - quizzes;
  const more = [answers > 0 && `${count(answers, "answer")} could not be used`, quizzes > 0 && `${quizzes === 1 ? "1 quiz" : `${quizzes} quizzes`} could not be used`, unread.length > 0 && `${count(unread.length, "file")} could not be read`];
  return (
    <section aria-label="Notes in Obsidian" className="border-line mt-16 border-t pt-2 wrap-anywhere">
      <details open={needsAttention}>
        <summary className={`flex min-h-11 w-fit cursor-pointer items-center ${needsAttention ? "font-semibold" : "text-muted hover:text-ink text-sm"}`}>
          {[line, ...more].filter(Boolean).join(", ")}
        </summary>
        <div className="text-muted mt-1 grid max-w-[60ch] gap-3">
          {details.map((detail) => <p key={detail}>{detail}</p>)}
          {refused.length > 0 && <LeftOut why={quizzes ? "These files in the exchange were left out. Nothing else is affected." : "These answers in the exchange were left out. Your questions stay as they are."} files={refused} />}
          {unread.length > 0 && <LeftOut why="These files in Notes/Mine are too large, too many, or not text." files={unread.map((file) => ({ file }))} />}
        </div>
      </details>
    </section>
  );
}

function LeftOut({ why, files }: { why: string; files: { file: string; reason?: string }[] }) {
  return (
    <div>
      <p>{why}</p>
      <ul className="mt-2 grid gap-2">
        {files.slice(0, mostShown).map(({ file, reason }) => (
          <li key={file}>
            <bdi className="text-ink font-mono text-sm">{file}</bdi>
            {reason && <><br />{reason}.</>}
          </li>
        ))}
      </ul>
      {files.length > mostShown && <p className="mt-2">And {files.length - mostShown} more.</p>}
    </div>
  );
}

function describe({ notes, exchange }: Status, timeZone?: string): { line: string; details: string[]; needsAttention: boolean } {
  const isSafe = "Nothing is lost: the app keeps everything, and tries again while you use it.";
  const passedOn = exchange?.failure ? `What to ask you next could not be passed on, or answers and quizzes could not be fetched. ${exchange.failure}` : null;
  if (notes?.failure) {
    const since = notes.writtenAt ? `The files there are from ${shownMoment(notes.writtenAt, timeZone)}.` : "";
    return { line: "Your notes could not be written to Obsidian", details: [notes.failure, `${since} ${isSafe}`.trim(), ...(passedOn && exchange?.failure !== notes.failure ? [passedOn] : [])], needsAttention: true };
  }
  if (passedOn) return { line: "The exchange could not be updated", details: [passedOn, isSafe], needsAttention: true };
  if (!notes) {
    return { line: "Your notes are not in Obsidian yet", details: ["They are safe in the app. To have them in Obsidian too, the app needs a token of its own: docs/deploy.md has the steps."], needsAttention: false };
  }
  const about = "Each cheat sheet is a file in Notes/Auto of your vault. What you write in Notes/Mine shows up here.";
  if (notes.writtenAt) return { line: `Notes last written to Obsidian ${shownMoment(notes.writtenAt, timeZone)}`, details: [about], needsAttention: false };
  return { line: notes.isChecked ? "Your notes in Obsidian are up to date" : "Your notes will be in Obsidian soon", details: [about], needsAttention: false };
}

import type { Week } from "@/stats";
import type { StudyKind } from "@/studytime";
import { count, inDigits, listOf } from "@/words";
import { shownDay } from "../time-zone";

const places: Record<StudyKind, string> = { lesson: "in lessons", quiz: "in quizzes", review: "in Review", interview: "in interviews" };
const kinds = ["lesson", "quiz", "review", "interview"] as const;

/** Minutes by week. `since` is the first day that has any, or null when none was counted yet. */
export function WeekChart({ weeks, since }: { weeks: readonly Week[]; since: string | null }) {
  const most = Math.max(1, ...weeks.map(({ total }) => total));
  const current = weeks.at(-1);
  return (
    <section aria-labelledby="weeks">
      <h2 id="weeks" className="text-2xl font-semibold tracking-tight">Study time</h2>
      {current && (
        <>
          <p className="mt-3">This week: {count(current.total, "minute")}{partsOf(current)}.</p>
          <ol role="list" className="border-line mt-5 flex items-end gap-1 border-b">
            {weeks.map(({ monday, total }) => (
              <li key={monday} className="flex max-w-12 min-w-0 flex-1 flex-col items-center">
                <span className="sr-only">Week of {shownDay(monday)}: {count(total, "minute")}</span>
                {total > 0 && <span aria-hidden="true" className="text-muted text-xs whitespace-nowrap">{inDigits(total)}</span>}
                <svg viewBox="0 0 10 100" preserveAspectRatio="none" className="mt-1 h-24 w-full" aria-hidden="true">
                  <rect y={100 - (100 * total) / most} width="10" height={(100 * total) / most} className="fill-focus" />
                </svg>
              </li>
            ))}
          </ol>
          <p aria-hidden="true" className="text-muted mt-1 flex justify-between text-base">
            {weeks.length > 1 && <span>Week of {shownDay(weeks[0]?.monday ?? "")}</span>}
            <span>This week</span>
          </p>
        </>
      )}
      <p className="text-muted mt-3 max-w-[56ch] text-base">
        A minute counts until two minutes after you last did something in a lesson, a quiz, Review or an interview.{" "}
        {since === null ? "They count from now on." : `Counted since ${shownDay(since)}.`}
      </p>
    </section>
  );
}

function partsOf({ total, kinds: amounts }: Week): string {
  const parts = kinds.flatMap((kind) => (amounts[kind] ? [`${inDigits(amounts[kind])} ${places[kind]}`] : []));
  if (parts.length > 1) return `, ${listOf(parts)}`;
  return total ? `, ${parts.map((part) => part.replace(/^\S+/, "all")).join("")}` : "";
}

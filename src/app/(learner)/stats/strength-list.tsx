import Link from "next/link";
import type { Strength } from "@/stats";
import { count, listOf, resultNames } from "@/words";
import { Folded } from "./folded";
import type { Topic } from "./topics";

const names = { weak: "Weak", "getting-there": "Getting there", strong: "Strong" } as const;
const levels = ["weak", "getting-there", "strong"] as const;
/** More of a level are folded, so that the screen stays calm after a year. */
const SHOWN = 3;

/** How well each topic holds, the weakest first. */
export function StrengthList({ topics }: { topics: readonly Topic[] }) {
  const early = topics.filter(({ level }) => level === "too-early");
  const hasSaid = early.length < topics.length;
  return (
    <section aria-labelledby="strength">
      <h2 id="strength" className="text-2xl font-semibold tracking-tight">Strength by topic</h2>
      <p className="text-muted mt-2 max-w-[56ch]">
        {hasSaid
          ? "Each question counts once a day, with its first answer. A topic takes its last 10 of these, and at most 2 from one question. Partly counts as half."
          : "After 3 answers about a topic you see here how well it holds."}
      </p>
      {levels.map((level) => {
        const all = topics.filter((topic) => topic.level === level);
        if (!all.length) return null;
        return (
          <section key={level} aria-labelledby={`level-${level}`} className="mt-8">
            <h3 id={`level-${level}`} className="text-lg font-semibold">{names[level]}</h3>
            <TopicRows topics={all.slice(0, SHOWN)} />
            {all.length > SHOWN && (
              <Folded name={`${all.length - SHOWN} more: ${names[level]}`}>
                <TopicRows topics={all.slice(SHOWN)} />
              </Folded>
            )}
          </section>
        );
      })}
      {early.length > 0 && (
        <div className="mt-6">
          <Folded name={`${count(early.length, "topic")} ${early.length === 1 ? "is" : "are"} too early to say`} isOpen={!hasSaid}>
            <ul role="list" className="divide-line divide-y">
              {early.map(({ id, title, results }) => (
                <li key={id} className="py-3">
                  <span dir="auto" className="break-words">{title}</span>
                  <span className="text-muted block text-base">{count(results.length, "answer")} so far</span>
                </li>
              ))}
            </ul>
          </Folded>
        </div>
      )}
    </section>
  );
}

function TopicRows({ topics }: { topics: readonly Topic[] }) {
  return (
    <ul role="list" className="divide-line divide-y">
      {topics.map((topic) => (
        <li key={topic.id} className="flex flex-wrap items-center justify-between gap-x-6 py-3">
          <div className="min-w-0 flex-1 basis-64">
            <span id={`topic-${topic.id}`} dir="auto" className="font-medium break-words">{topic.title}</span>
            <Answers results={topic.results} />
            <p className="text-muted text-base">{reasonOf(topic)}</p>
          </div>
          {topic.level === "weak" && topic.help && (
            <Link id={`help-${topic.id}`} href={topic.help.href} aria-labelledby={`help-${topic.id} topic-${topic.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
              {topic.help.name}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

function reasonOf({ level, results, isLaterDayMissing, help }: Topic): string {
  const amounts = (["got-it", "partly", "not-yet"] as const).flatMap((wanted) => {
    const amount = results.filter((result) => result === wanted).length;
    return amount ? [`${amount} ${resultNames[wanted]}`] : [];
  });
  return [
    `${listOf(amounts)} in the last ${results.length} answers.`,
    ...(isLaterDayMissing ? ["Strong also needs a Got it on a later day."] : []),
    ...(level === "weak" && !help ? ["Its lesson can’t be opened now."] : []),
  ].join(" ");
}

const SIZE = 12;
const STEP = SIZE + 4;

/** One square for each answer, the oldest first: full, half or empty. The words after it say the same. */
function Answers({ results }: Pick<Strength, "results">) {
  const width = results.length * STEP - (STEP - SIZE);
  return (
    <svg viewBox={`0 0 ${width} ${SIZE}`} width={width} height={SIZE} className="my-1.5" aria-hidden="true">
      {results.map((result, index) => (
        <g key={index} transform={`translate(${index * STEP} 0)`}>
          {result !== "not-yet" && <rect width={result === "got-it" ? SIZE : SIZE / 2} height={SIZE} rx="2" className="fill-result" />}
          <rect x="0.75" y="0.75" width={SIZE - 1.5} height={SIZE - 1.5} rx="2" className={`fill-none ${result === "not-yet" ? "stroke-edge" : "stroke-result"}`} strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

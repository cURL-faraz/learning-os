import { PrimaryLink } from "@/ui";
import { count } from "@/words";
import type { ShownNode } from "./describe";
import { Slab } from "./slabs";

const difficulties = ["Light", "Medium", "Hard"];

/** What a node is about and the one thing to do with it. The same on every screen size. */
export function NodeDetails({ node, titleId, onSelect, onLeave }: {
  node: ShownNode;
  titleId: string;
  onSelect: (id: string) => void;
  /** Before a link goes to another part of the page. */
  onLeave?: () => void;
}) {
  const { title, topic, state, status, lessonId, lesson, minutes, difficulty, demand, requires, requiresLabel, neededFirst } = node;
  return (
    <>
      <p className="text-muted flex items-center gap-2 wrap-anywhere">
        <Slab state={state} className="-ml-1 h-9 w-auto shrink-0" />
        {status}
      </p>
      <h2 id={titleId} tabIndex={-1} dir="auto" className="mt-2 text-2xl leading-tight font-semibold text-balance wrap-anywhere outline-none">
        {title}
      </h2>
      {topic && (
        <p className="text-muted mt-1 text-sm wrap-anywhere">
          Topic: <bdi>{topic}</bdi>
        </p>
      )}
      {lesson && <p className="mt-3">{lesson.summary}</p>}
      {state === "coming" && (
        <p className="mt-3">This lesson is not written yet. It opens here as soon as it is.</p>
      )}
      {state === "broken" && (
        <p className="mt-3">
          This lesson has a mistake in its file.{" "}
          <a href="#vault" onClick={onLeave} className="underline underline-offset-4">
            See what to fix
          </a>
        </p>
      )}

      <div className="mt-5 empty:hidden">
        {lessonId && (state === "started" || state === "next" || state === "open") && (
          <PrimaryLink href={`/lessons/${lessonId}`}>{state === "started" ? "Resume" : "Start"}</PrimaryLink>
        )}
        {lessonId && state === "done" && (
          <a href={`/lessons/${lessonId}`} className={quietButton}>
            Open again
          </a>
        )}
        {neededFirst && (
          <button type="button" className={quietButton} onClick={() => { onSelect(neededFirst.id); }}>
            <span>Go to “<bdi>{neededFirst.title}</bdi>” first</span>
          </button>
        )}
      </div>

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3">
        <Fact name={state === "started" ? "Time left" : "Time box"}>{count(minutes, "minute")}</Fact>
        <Fact name="Difficulty">
          {difficulties[difficulty - 1]}
          <span className="text-muted">, {difficulty} of 3</span>
        </Fact>
        {demand !== null && (
          <Fact name="Demand">
            {Math.round(demand * 100)}%
            <span className="text-muted block text-sm">of the job postings we looked at ask for this</span>
          </Fact>
        )}
        {requires.length > 0 && (
          <Fact name={requiresLabel}>
            <ul role="list">
              {requires.map((required) => (
                <li key={required.id}>
                  <bdi>{required.title}</bdi>
                  {required.isDone && <span className="text-muted">, done</span>}
                </li>
              ))}
            </ul>
          </Fact>
        )}
        {lesson && (
          <Fact name="Inside">
            {lesson.inside}
            <details>
              <summary className="text-muted hover:text-ink flex min-h-11 w-fit cursor-pointer list-none items-center underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                See the steps
              </summary>
              <ol className="grid list-decimal gap-1 pl-5">
                {lesson.steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            </details>
          </Fact>
        )}
        {lesson && <Fact name="Afterwards">{lesson.outcome}</Fact>}
      </dl>
    </>
  );
}

const quietButton =
  "border-edge hover:border-focus inline-flex min-h-12 cursor-pointer items-center rounded-lg border px-5 py-2 text-left wrap-anywhere transition-colors";

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </>
  );
}

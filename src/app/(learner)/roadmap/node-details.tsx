import { PrimaryLink } from "@/ui";
import type { ShownNode } from "./describe";
import { Slab } from "./slabs";

const difficulties = ["Light", "Medium", "Hard"];

/** What a node is about and the one thing to do with it. The same on every screen size. */
export function NodeDetails({ node, titleId, onSelect }: {
  node: ShownNode;
  titleId: string;
  onSelect: (id: string) => void;
}) {
  const { title, state, status, lessonId, lesson, minutes, difficulty, demand, requires, neededFirst } = node;
  return (
    <>
      <p className="text-muted flex items-center gap-2">
        <Slab state={state} className="-ml-1 h-9 w-auto shrink-0" />
        {status}
      </p>
      <h2 id={titleId} tabIndex={-1} className="mt-2 text-2xl leading-tight font-semibold text-balance outline-none">
        {title}
      </h2>
      {lesson && <p className="mt-3">{lesson.summary}</p>}
      {state === "coming" && (
        <p className="mt-3">This lesson is not written yet. It opens here as soon as it is.</p>
      )}
      {state === "broken" && (
        <p className="mt-3">
          This lesson has a mistake in its file.{" "}
          <a href="#vault" className="underline underline-offset-4">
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
            Go to {neededFirst.title} first
          </button>
        )}
      </div>

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3">
        <Fact name={state === "started" ? "Time left" : "Time box"}>{minutes} minutes</Fact>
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
          <Fact name="Needs first">
            <ul role="list">
              {requires.map((required) => (
                <li key={required.id}>
                  {required.title}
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
  "border-edge hover:border-focus inline-flex min-h-12 cursor-pointer items-center rounded-lg border px-5 text-left transition-colors";

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd>{children}</dd>
    </>
  );
}

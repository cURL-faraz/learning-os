import type { CSSProperties, ReactNode, Ref } from "react";
import type { PartView, StepView } from "./lesson-view";
import { elementIdOf } from "./standing";

const beside = "lg:col-start-2 lg:group-has-data-map/step:col-start-1 lg:group-has-data-map/step:max-w-[42rem]";

interface StepContentProps {
  step: StepView;
  heading: Ref<HTMLHeadingElement>;
  showPart: (part: PartView, index: number) => ReactNode;
  /** The text under the hood. */
  hood: ReactNode;
  hasMoved: boolean;
}

/**
 * With a visual: that on the left and the rest on the right, or all in the order written on a phone.
 * While a board shows its whole map, that takes the full width and the rest goes below it.
 * Without one: a single column that is easy to read. An exercise gets the full width.
 */
export function StepContent({ step, heading, showPart, hood, hasMoved }: StepContentProps) {
  const { title, core, underTheHood, sources } = step;
  const hasVisual = core.some(({ kind }) => kind === "board" || kind === "scene");
  const hasExercise = core.some(({ kind }) => kind === "exercise");
  const more = (underTheHood !== null || sources.length > 0) && (
    <div className="border-line border-t">
      {underTheHood && (
        <details className="group border-line border-b">
          <Fold name="Under the hood" note={`${underTheHood.readingMinutes} min read`} />
          <div className="pb-5">
            {hood}
          </div>
        </details>
      )}
      {sources.length > 0 && (
        <details className="group">
          <Fold name="Source" note="" />
          <ul className="text-muted grid gap-3 pb-4">
            {sources.map(({ source, detail }, index) => (
              <li key={index}>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-ink inline-block min-h-11 py-2 underline underline-offset-4">
                    {source.title}
                  </a>
                ) : (
                  <span className="text-ink">{source.title}</span>
                )}
                {detail && <span className="prose block" dangerouslySetInnerHTML={{ __html: detail }} />}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
  const rows = core.length + 1;
  return (
    <div
      className={`grid grid-cols-1 gap-y-6 ${hasMoved ? "animate-step-in" : ""} ${
        hasVisual ? "group/step gap-x-12 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:grid-rows-(--rows) lg:has-data-map:grid-cols-1 lg:has-data-map:grid-rows-none" : `mx-auto w-full *:max-w-[42rem] ${hasExercise ? "" : "max-w-[42rem]"}`
      }`}
      // The last row takes what is left of the visual's height, so the text stays together at the top.
      style={hasVisual ? ({ "--rows": `repeat(${rows}, auto) 1fr` } as CSSProperties) : undefined}
    >
      <h2 ref={heading} tabIndex={-1} dir="auto" className="text-3xl leading-tight font-semibold tracking-tight text-balance outline-none sm:text-4xl">
        {title}
      </h2>
      {core.map((part, index) => {
        const isVisual = part.kind === "board" || part.kind === "scene";
        const place = hasVisual ? (isVisual ? "lg:col-start-1 lg:row-start-1 lg:row-end-[-1] lg:group-has-data-map/step:row-end-2" : beside) : part.kind === "exercise" ? "max-w-none!" : "";
        return (
          <div key={index} id={elementIdOf(part)} tabIndex={elementIdOf(part) ? -1 : undefined} className={`min-w-0 scroll-mt-4 outline-none ${place}`}>
            {showPart(part, index)}
          </div>
        );
      })}
      {more && <div className={`min-w-0 ${hasVisual ? beside : ""}`}>{more}</div>}
    </div>
  );
}

export function Fold({ name, note }: { name: string; note: string }) {
  return (
    <summary className="hover:text-focus flex min-h-12 cursor-pointer list-none items-center gap-3 py-2 transition-colors [&::-webkit-details-marker]:hidden">
      <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0 fill-none stroke-current stroke-2 transition-transform group-open:rotate-90">
        <path d="M4 2l4 4-4 4" />
      </svg>
      <span dir="auto" className="font-medium">{name}</span>
      {note && <span className="text-muted">{note}</span>}
    </summary>
  );
}

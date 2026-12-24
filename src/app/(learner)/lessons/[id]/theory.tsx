import type { StepView } from "./lesson-view";
import { Prose } from "./prose";
import { Fold } from "./step-content";

/** The text of the steps before an exercise, folded by step. Their scenes and boards stay on the step itself. */
export function Theory({ steps, onPick }: { steps: readonly StepView[]; onPick: (step: number) => void }) {
  if (!steps.length) return <p className="text-muted">There are no steps before this one.</p>;
  return (
    <div>
      {steps.map(({ title, core }, index) => {
        const texts = core.flatMap((part) => (part.kind === "text" ? part.html : []));
        return (
          <details key={index} className="group border-line border-b">
            <Fold name={title} note="" />
            <div className="grid grid-cols-1 gap-4 pb-4">
              {texts.length ? texts.map((html, at) => <Prose key={at} html={html} />) : <p className="text-muted">This step has no text of its own.</p>}
              <div>
                <button type="button" onClick={() => { onPick(index); }} className="hover:text-focus min-h-11 cursor-pointer underline underline-offset-4">
                  Go to step {index + 1}
                </button>
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}

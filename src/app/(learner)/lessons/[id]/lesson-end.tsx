import { PathAhead, PrimaryButton, PrimaryLink } from "@/ui";
import { count } from "@/words";
import type { LessonView, Standing } from "./lesson-view";

interface Props extends Standing {
  lesson: LessonView;
  onPick: (step: number) => void;
}

/** Follows the last step: the lesson is done, or its exercises are left. */
export function LessonEnd({ lesson, isDone, exercisesLeft, onPick }: Props) {
  const { outcome, steps } = lesson;
  if (isDone) {
    return (
      <div className="bg-surface border-line grid items-center gap-8 rounded-2xl border p-6 sm:grid-cols-[1fr_auto] sm:p-10">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">Lesson done</h2>
          <p dir="auto" className="mt-3 mb-7 max-w-[44ch] text-xl leading-normal">{outcome}</p>
          <PrimaryLink href="/">Go to Today</PrimaryLink>
        </div>
        <PathAhead slabs={Array.from({ length: Math.min(steps.length, 6) }, () => "past" as const)} className="hidden max-h-44 w-40 sm:block" />
      </div>
    );
  }
  const left = steps.flatMap(({ core }, step) =>
    core.flatMap((part) => (part.kind === "exercise" && exercisesLeft.includes(part.exercise.id) ? { ...part.exercise, step } : [])),
  );
  if (!left.length) return null;
  // One on this last step is in view already.
  const [first, ...others] = left.filter(({ step }) => step < steps.length - 1);
  const isOneHere = left.some(({ step }) => step === steps.length - 1);
  return (
    <div className="bg-surface border-line rounded-2xl border p-6 sm:p-10">
      <h2 className="text-2xl font-semibold tracking-tight">{count(left.length, "exercise")} left</h2>
      <p className="text-muted mt-2">
        Pass {left.length === 1 ? "the" : "each"} exercise or open its solution, and the lesson is done.
      </p>
      {first && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <PrimaryButton isQuiet={isOneHere} onClick={() => { onPick(first.step); }}>{`Go to “${first.title}”`}</PrimaryButton>
          {others.map(({ id, title, step }) => (
            <button key={id} type="button" onClick={() => { onPick(step); }} className="min-h-12 cursor-pointer px-2 underline underline-offset-4">
              {title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { PathAhead, PrimaryButton, PrimaryLink } from "@/ui";
import { count } from "@/words";

export interface ExerciseLeft {
  title: string;
  step: number;
}

interface Props {
  outcome: string;
  total: number;
  isDone: boolean;
  left: ExerciseLeft[];
  onPick: (step: number) => void;
}

/** Follows the last step: the lesson is done, or its exercises are left. */
export function LessonEnd({ outcome, total, isDone, left, onPick }: Props) {
  if (isDone) {
    return (
      <div className="bg-surface border-line grid items-center gap-8 rounded-2xl border p-6 sm:grid-cols-[1fr_auto] sm:p-10">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">Lesson done</h2>
          <p dir="auto" className="mt-3 mb-7 max-w-[44ch] text-xl leading-normal">{outcome}</p>
          <PrimaryLink href="/">Go to Today</PrimaryLink>
        </div>
        <PathAhead slabs={Array.from({ length: Math.min(total, 6) }, () => "past" as const)} className="hidden max-h-44 w-40 sm:block" />
      </div>
    );
  }
  const [first, ...others] = left;
  if (!first) return null;
  return (
    <div className="bg-surface border-line rounded-2xl border p-6 sm:p-10">
      <h2 className="text-2xl font-semibold tracking-tight">{count(left.length, "exercise")} left</h2>
      <p className="text-muted mt-2 mb-6">You have seen every step. Pass the exercise or open its solution, and the lesson is done.</p>
      <div className="flex flex-wrap items-center gap-3">
        <PrimaryButton onClick={() => { onPick(first.step); }}>{`Go to “${first.title}”`}</PrimaryButton>
        {others.map(({ title, step }) => (
          <button key={title} type="button" onClick={() => { onPick(step); }} className="min-h-12 cursor-pointer px-2 underline underline-offset-4">
            {title}
          </button>
        ))}
      </div>
    </div>
  );
}

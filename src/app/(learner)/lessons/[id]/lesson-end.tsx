import Link from "next/link";
import { PathAhead, PrimaryLink } from "@/ui";
import { amounts, listOf } from "@/words";
import type { LessonView, PartView } from "./lesson-view";
import { ratings } from "./question-card";
import { elementIdOf, isLeft, type Standing } from "./standing";

interface Props {
  lesson: LessonView;
  standing: Standing;
  onPick: (step: number) => void;
}

/** Follows the last step: what is left, or what was done. */
export function LessonEnd({ lesson, standing, onPick }: Props) {
  if (standing.isDone) return <Done lesson={lesson} standing={standing} />;
  const last = lesson.steps.length - 1;
  const left = lesson.steps.flatMap(({ core }, step) => core.filter((part) => isLeft(part, standing)).flatMap((part) => describe(part, step)));
  if (!left.length) return null;
  const amount = (kind: Left["kind"]) => left.filter((part) => part.kind === kind).length;
  const [exercises, questions] = [amount("exercise"), amount("question")];
  const how = [
    exercises > 0 && `Pass ${exercises === 1 ? "the exercise" : "each exercise"} or skip it for now.`,
    questions > 0 && `Answer ${questions === 1 ? "the question" : "each question"} once, right or wrong.`,
  ].filter(Boolean);
  return (
    <div className="bg-surface border-line rounded-2xl border p-6 sm:p-10">
      <h2 className="text-2xl font-semibold tracking-tight">{listOf(amounts(exercises, questions))} left</h2>
      <p className="text-muted mt-2">{how.join(" ")} Then the lesson is done.</p>
      <ul role="list" className="divide-line border-line mt-5 divide-y border-y">
        {left.map(({ kind, elementId, title, step }) => (
          <li key={elementId}>
            <button
              type="button"
              onClick={() => {
                if (step === last) goToElement(elementId);
                else onPick(step);
              }}
              className="group flex min-h-14 w-full cursor-pointer flex-wrap items-baseline justify-between gap-x-6 py-3 text-left"
            >
              <span dir="auto" className="group-hover:text-focus line-clamp-2 min-w-0 flex-1 basis-60 underline underline-offset-4 transition-colors">{title}</span>
              <span className="text-muted shrink-0">
                {kind === "exercise" ? "Exercise" : "Question"}, {step === last ? "on this step" : `step ${step + 1}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Left {
  kind: "exercise" | "question";
  elementId: string;
  title: string;
  step: number;
}

function describe(part: PartView, step: number): Left[] {
  const elementId = elementIdOf(part) ?? "";
  if (part.kind === "exercise") return [{ kind: part.kind, elementId, title: part.exercise.title, step }];
  return part.kind === "question" ? [{ kind: part.kind, elementId, title: part.question.prompt, step }] : [];
}

function goToElement(id: string) {
  const element = document.getElementById(id);
  element?.scrollIntoView({ block: "start" });
  element?.focus({ preventScroll: true });
}

function Done({ lesson, standing }: Pick<Props, "lesson" | "standing">) {
  const [exercises, questions] = [Object.values(standing.exercises), Object.values(standing.questions)];
  // A line may break between two amounts, not inside one.
  const tally = (parts: [amount: number, words: string][]) =>
    parts.filter(([amount]) => amount > 0).map(([amount, words]) => `${amount} ${words}`.replaceAll(" ", "\u00a0")).join(", ");
  const inState = (state: string) => exercises.filter((exercise) => exercise.state === state).length;
  const withResult = (result: string | null) => questions.filter((question) => question.result === result).length;
  const isToReview = (part: { isToReview: boolean }) => part.isToReview;
  const toReview = amounts(exercises.filter(isToReview).length, questions.filter(isToReview).length);
  const facts = [
    // A lesson can have been done before one of these was left, so that is said as well.
    ["Exercises", tally([[inState("passed"), "passed"], [inState("skipped"), "skipped"], [inState("left"), "not passed yet"]])],
    [
      "Questions",
      tally([
        [withResult("got-it"), ratings["got-it"]],
        [withResult("partly"), ratings.partly],
        [withResult("not-yet"), ratings["not-yet"]],
        [withResult(null), "not answered"],
      ]),
    ],
    ["To review", exercises.length + questions.length ? listOf(toReview) || "Nothing" : ""],
  ].filter(([, text]) => text);
  return (
    <div className="bg-surface border-line grid items-center gap-8 rounded-2xl border p-6 sm:grid-cols-[1fr_auto] sm:p-10">
      <div>
        <h2 className="text-3xl font-semibold tracking-tight">Lesson done</h2>
        <p dir="auto" className="mt-3 max-w-[44ch] text-xl leading-normal">{lesson.outcome}</p>
        {facts.length > 0 && (
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            {facts.map(([name, text]) => (
              <div key={name} className="contents">
                <dt className="text-muted">{name}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
          {toReview.length > 0 && (
            <Link href="/review" className="inline-flex min-h-12 items-center underline underline-offset-4">Go to Review</Link>
          )}
          <Link href={`/notes/${lesson.id}`} className="inline-flex min-h-12 items-center underline underline-offset-4">See the cheat sheet</Link>
        </div>
      </div>
      <PathAhead slabs={Array.from({ length: Math.min(lesson.steps.length, 6) }, () => "past" as const)} className="hidden max-h-44 w-40 sm:block" />
    </div>
  );
}

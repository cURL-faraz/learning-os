import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireLearner } from "@/auth";
import type { Lesson } from "@/content";
import { planSession, type LessonSession, type NoSession } from "@/planner";
import { timeChoices, type ReviewItem, type TimeChoice } from "@/progress";
import { countQuestions } from "@/questions";
import { PathAhead, PrimaryButton, PrimaryLink, type SlabLook } from "@/ui";
import { amounts, count, listOf } from "@/words";
import { pickDepth } from "./actions";
import { getLearningState, getToReview, type LearningState, type NoRoadmap } from "./learning-state";
import { ChangeTime, TimeQuestion } from "./time-choice";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const { id } = await requireLearner();
  const [state, toReview, parked] = [await getLearningState(id), await getToReview(id), await countQuestions(id)];
  return (
    <>
      <ToDoNow state={state} />
      <Again toReview={toReview ?? []} parked={parked} done={state.kind === "ready" ? doneLessons(state) : []} />
    </>
  );
}

function ToDoNow({ state }: { state: LearningState | NoRoadmap }) {
  if (state.kind !== "ready") return <Notice {...withoutRoadmap[state.kind]} action={vaultLink} />;

  const { minutes } = state.choices;
  const session = planSession(minutes ?? timeChoices[0], state.input);
  // When there is nothing to start, asking for time would only lead to a dead end.
  if (session.kind === "nothing") {
    return <Notice title={titleOf(session)} text={session.reason} action={nextStep(session)} />;
  }
  if (!minutes) {
    return (
      <>
        <h1>How much time do you have?</h1>
        <TimeQuestion choices={timeChoices} />
      </>
    );
  }
  return <SessionCard session={session} minutes={minutes} />;
}

function SessionCard({ session, minutes }: { session: LessonSession; minutes: TimeChoice }) {
  const { lessonId, title, isResume, isPart, steps, reason, timing } = session;
  const slabs = Array.from({ length: steps.total }, (_, index): SlabLook => {
    if (index + 1 < steps.from) return "past";
    return index + 1 <= steps.to ? "now" : "ahead";
  });
  return (
    <>
      <section
        aria-labelledby="session"
        className="bg-surface border-line grid items-center gap-x-10 gap-y-8 rounded-2xl border p-6 sm:p-10 md:grid-cols-[1fr_auto]"
      >
        <div>
          <h1 id="session">{title}</h1>
          <p className="mt-4 text-xl">
            <span className="font-semibold">{count(session.minutes, "minute")}</span>
            {(isPart || isResume) && (
              <span className="text-muted">
                {steps.from === steps.to ? `, step ${steps.from}` : `, steps ${steps.from} to ${steps.to}`} of {steps.total}
              </span>
            )}
          </p>
          <p className="text-muted mt-2 mb-8 max-w-[44ch]">{timing ? `${reason} ${timing}` : reason}</p>
          <PrimaryLink href={`/lessons/${lessonId}${isPart ? `?until=${steps.to}` : ""}`} size="large">
            {isResume ? "Resume" : "Start"}
          </PrimaryLink>
        </div>
        <PathAhead slabs={slabs} className="hidden max-h-80 w-56 md:block" />
      </section>
      <ChangeTime choices={timeChoices} minutes={minutes} />
    </>
  );
}

/** The last done lessons that can be opened, the latest first. */
function doneLessons({ lessons, progress }: LearningState): Lesson[] {
  return [...progress]
    .flatMap(([id, { doneAt }]) => (doneAt ? { id, doneAt } : []))
    .sort((a, b) => b.doneAt.getTime() - a.doneAt.getTime())
    .flatMap(({ id }) => lessons.get(id) ?? []);
}

const DONE_SHOWN = 3;

/** What to come back to. It stays quiet: the next lesson is the main thing on Today. */
function Again({ toReview, parked, done }: { toReview: ReviewItem[]; parked: { open: number; answered: number }; done: Lesson[] }) {
  const hasReview = toReview.length + parked.open + parked.answered > 0;
  if (!hasReview && !done.length) return null;
  const amountOf = (kind: ReviewItem["kind"]) => toReview.filter((item) => item.kind === kind).length;
  const left = [...amounts(amountOf("exercise"), amountOf("question")), ...(parked.open ? [count(parked.open, "parked question")] : [])];
  return (
    <div className="border-line mt-12 grid gap-x-12 gap-y-8 border-t pt-8 md:grid-cols-2">
      {hasReview && (
        <section aria-labelledby="to-review">
          <h2 id="to-review" className="text-lg font-semibold">To review</h2>
          <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
            <span>{left.length ? listOf(left) : "Your answered questions"}</span>
            <Link href="/review" className={quietLink}>Go to Review</Link>
          </div>
        </section>
      )}
      {done.length > 0 && (
        <section aria-labelledby="done">
          <h2 id="done" className="text-lg font-semibold">Done lessons</h2>
          <ul role="list" className="mt-1">
            {done.slice(0, DONE_SHOWN).map(({ id, title }) => (
              <li key={id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-6">
                <span id={`done-${id}`} dir="auto">{title}</span>
                <Link id={`open-${id}`} href={`/lessons/${id}`} aria-labelledby={`open-${id} done-${id}`} className={quietLink}>
                  Review lesson
                </Link>
              </li>
            ))}
          </ul>
          {done.length > DONE_SHOWN && (
            <Link href="/roadmap" className={quietLink}>See all on the roadmap</Link>
          )}
        </section>
      )}
    </div>
  );
}

const quietLink = "inline-flex min-h-11 items-center underline underline-offset-4";

function Notice({ title, text, action }: { title: string; text: string; action: ReactNode }) {
  return (
    <div className="grid items-center gap-x-12 gap-y-10 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>{title}</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">{text}</p>
        {action}
      </div>
      <PathAhead className="w-full max-w-56 md:max-w-sm md:justify-self-center" />
    </div>
  );
}

const vaultLink = <PrimaryLink href="/roadmap#vault">See what to do</PrimaryLink>;

const withoutRoadmap: Record<NoRoadmap["kind"], { title: string; text: string }> = {
  "no-vault": { title: "Connect your vault", text: "Your lessons live there. Once it is connected, your next one is here." },
  "no-roadmap": { title: "No roadmap yet", text: "The vault has no roadmap yet. Once there is one, your next lesson is here." },
  "broken-roadmap": { title: "The roadmap needs a fix", text: "Its file has a mistake, so there is no next lesson to show." },
  "unreadable-vault": { title: "The vault could not be read", text: "Your progress is safe. Reading it again often helps." },
};

const nothing: Record<NoSession["why"], string> = {
  "all-done": "You finished your roadmap",
  "job-ready-done": "Job-ready is done",
  waiting: "You are up to date",
  "none-written": "No lesson is ready yet",
  broken: "The next lesson needs a fix",
  "broken-roadmap": "A roadmap needs a fix",
};

function titleOf({ why, hasDeep }: NoSession): string {
  return hasDeep && why !== "job-ready-done" ? "Deep has a lesson for you" : nothing[why];
}

/** An open Deep lesson comes before anything else: it is the one thing that can be started. */
function nextStep({ why, hasDeep }: NoSession): ReactNode {
  const isFixNeeded = why === "broken" || why === "broken-roadmap";
  if (!hasDeep) return isFixNeeded ? vaultLink : <PrimaryLink href="/roadmap">See the roadmap</PrimaryLink>;
  return (
    <form action={pickDepth} className="flex flex-wrap items-center gap-6">
      <input type="hidden" name="depth" value="deep" />
      <PrimaryButton>Go on with Deep</PrimaryButton>
      <Link href={isFixNeeded ? "/roadmap#vault" : "/roadmap"} className="underline underline-offset-4">
        {isFixNeeded ? "See what to fix" : "See the roadmap"}
      </Link>
    </form>
  );
}

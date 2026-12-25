import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireLearner } from "@/auth";
import type { Lesson } from "@/content";
import { planSession, type LessonSession, type NoSession, type ReviewPlan, type Session } from "@/planner";
import { timeChoices, type TimeChoice } from "@/progress";
import { countQuestions } from "@/questions";
import { getBankOffer } from "@/quiz";
import { PathAhead, PrimaryButton, PrimaryLink, type SlabLook } from "@/ui";
import { amounts, count, listOf } from "@/words";
import { pickDepth } from "./actions";
import { Again } from "./again";
import { getLearningState, getToReview, getWaiting, ifVaultCanBeRead, planToday, readLessons, type LearningState, type NoRoadmap } from "./learning-state";
import { QuizCard } from "./quiz/quiz-card";
import { WayIn } from "./quiz/way-in";
import { ChangeTime, TimeQuestion } from "./time-choice";
import { whenIs } from "./time-zone";
import { getLearnerDay, getToday } from "./today";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const { id } = await requireLearner();
  const [state, toReview, parked] = [await getLearningState(id), await getToReview(id), await countQuestions(id)];
  const waiting = await getWaiting(id);
  const { quiz, interview } = waiting ?? { quiz: null, interview: null };
  const offer = waiting && !quiz && !interview ? await ifVaultCanBeRead(async () => getBankOffer(id, readLessons, await getLearnerDay())) : null;
  const done = state.kind === "ready" ? doneLessons(state) : [];
  const review = toReview ?? { items: [], nextDue: null, reviewedToday: [] };
  const minutes = state.kind === "ready" ? state.choices.minutes : null;
  const session = state.kind === "ready" ? planSession(minutes ?? timeChoices[0], state.input) : null;
  const plan = planToday(review, minutes);
  const isReviewNext = session?.kind === "nothing" && isAllDone(session) && plan.questions > 0;
  // Asking for time only makes sense when an answer could change what is proposed.
  const isTimeAsked = isReviewNext && !minutes && plan.minutes > timeChoices[0];
  const isReviewNow = isReviewNext && !isTimeAsked;
  /** After the review it is the one main thing. Before that, and beside a lesson, it is a quiet line. */
  const isQuizNext = session?.kind === "nothing" && isAllDone(session) && !isReviewNext && quiz !== null;
  const exercises = review.items.filter(({ kind }) => kind === "exercise").length;
  const questions = review.items.filter(({ kind }) => kind === "question").length;
  const answeredToday = review.items.filter((item) => item.kind === "question" && item.isAnsweredToday).length;
  return (
    <>
      {state.kind !== "ready" && <Notice {...withoutRoadmap[state.kind]} action={vaultLink} />}
      {isReviewNow && <ReviewCard plan={plan} session={session} minutes={minutes} />}
      {isTimeAsked && <AskTime />}
      {isQuizNext && <QuizCard quiz={quiz} today={await getToday()} reason={session.reason} beside={session.hasDeep && <GoDeep />} />}
      {session && !isReviewNext && !isQuizNext && (
        <ToDoNow
          session={session}
          minutes={minutes}
          hasWaiting={questions > 0}
          isInterviewOpen={interview !== null}
          canDoMore={planToday(review, null).questions > 0}
          comingBack={review.nextDue && `The next question comes back ${whenIs(review.nextDue, await getToday())}.`}
        />
      )}
      {waiting && <WayIn {...waiting} canMake={offer?.kind === "ready" ? offer.questions : null} isQuizAbove={isQuizNext} today={await getToday()} />}
      <Again toReview={toReviewText(exercises, isReviewNow ? answeredToday : questions, parked)}>{done.length > 0 && <DoneLessons done={done} />}</Again>
    </>
  );
}

interface ToDoNowProps {
  session: Session;
  minutes: TimeChoice | null;
  /** Questions are to review, but no longer today. */
  hasWaiting: boolean;
  /** Then the day is not done, only its review. */
  isInterviewOpen: boolean;
  /** With more time, some of them would be proposed today. */
  canDoMore: boolean;
  /** When the next question is due, in a sentence. */
  comingBack: string | null;
}

function ToDoNow({ session, minutes, hasWaiting, isInterviewOpen, canDoMore, comingBack }: ToDoNowProps) {
  // When there is nothing to start, asking for time would only lead to a dead end.
  if (session.kind === "nothing") {
    if (isAllDone(session) && hasWaiting) {
      return (
        <>
          <Notice title={isInterviewOpen ? "Enough review for today" : "Done for today"} text={`${session.reason} What is left to review can wait.`} action={nextStep(session)} />
          {minutes && canDoMore && <ChangeTime choices={timeChoices} minutes={minutes} />}
        </>
      );
    }
    return <Notice title={titleOf(session)} text={isAllDone(session) && comingBack ? `${session.reason} ${comingBack}` : session.reason} action={nextStep(session)} />;
  }
  if (!minutes) return <AskTime />;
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

/** Nothing at this depth is left to start, and nothing needs a fix first. */
const isAllDone = ({ why }: NoSession) => why === "all-done" || why === "job-ready-done" || why === "waiting";

/** The main thing when every lesson is done. */
function ReviewCard({ plan, session, minutes }: { plan: ReviewPlan; session: NoSession; minutes: TimeChoice | null }) {
  return (
    <>
      <section
        aria-labelledby="session"
        className="bg-surface border-line grid items-center gap-x-10 gap-y-8 rounded-2xl border p-6 sm:p-10 md:grid-cols-[1fr_auto]"
      >
        <div>
          <h1 id="session">Time to review</h1>
          <p className="mt-4 text-xl">
            <span className="font-semibold">{count(plan.questions, "question")}</span>
            <span className="text-muted">, about {count(plan.minutes, "minute")}</span>
          </p>
          <p className="text-muted mt-2 mb-8 max-w-[44ch]">
            {session.reason} Answering from memory now helps you keep it.{plan.isPart && " These come first, and the rest can wait."}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <PrimaryLink href="/review" size="large">Start</PrimaryLink>
            {session.hasDeep && <GoDeep />}
          </div>
        </div>
        <PathAhead slabs={Array.from({ length: Math.min(plan.questions, 6) }, () => "now" as const)} className="hidden max-h-60 w-56 md:block" />
      </section>
      {minutes && <ChangeTime choices={timeChoices} minutes={minutes} />}
    </>
  );
}

/** Beside the main thing. */
function GoDeep() {
  return (
    <form action={pickDepth}>
      <input type="hidden" name="depth" value="deep" />
      <PrimaryButton isQuiet>Go on with Deep</PrimaryButton>
    </form>
  );
}

function AskTime() {
  return (
    <>
      <h1>How much time do you have?</h1>
      <TimeQuestion choices={timeChoices} />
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
const MANY = 10;

/** What is on Review, in words. Null when there is nothing. */
function toReviewText(exercises: number, questions: number, parked: { open: number; answered: number }): string | null {
  if (exercises + questions + parked.open + parked.answered === 0) return null;
  // A large number would only weigh on the learner.
  const amount = questions > MANY ? [...amounts(exercises, 0), `more than ${MANY} questions`] : amounts(exercises, questions);
  const left = [...amount, ...(parked.open ? [count(parked.open, "parked question")] : [])];
  return left.length ? listOf(left).replace(/^more/, "More") : "Your answered questions";
}

/** What to come back to stays quiet: the next lesson is the main thing on Today. */
function DoneLessons({ done }: { done: Lesson[] }) {
  return (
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

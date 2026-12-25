import type { Metadata } from "next";
import Link from "next/link";
import { requireLearner } from "@/auth";
import type { Roadmap } from "@/content";
import { mapRoadmap, type MappedLayer, type PlannerInput } from "@/planner";
import { countQuestions } from "@/questions";
import { heldOf, minutesByWeek, strengthsOf } from "@/stats";
import { getStudyTime } from "@/studytime";
import { PathAhead, PrimaryLink } from "@/ui";
import { count, inDigits } from "@/words";
import { describeOpen } from "../interview/interview-row";
import { evidenceFor, getLearningState, getToReview, getWaiting, planToday, type NoRoadmap, type Waiting } from "../learning-state";
import { whenIs } from "../time-zone";
import { getLearnerDay } from "../today";
import { Folded } from "./folded";
import { StrengthList } from "./strength-list";
import { topicsOf, type Topic } from "./topics";
import { WeekChart } from "./week-chart";

export const metadata: Metadata = { title: "Stats" };

/** How things stand, and the one thing that helps most. */
export default async function StatsPage() {
  const { id } = await requireLearner();
  const { today, timeZone } = await getLearnerDay();
  const [state, toReview, elsewhere, parked, { answers }, days] = await Promise.all([getLearningState(id), getToReview(id), getWaiting(id), countQuestions(id), evidenceFor(id), getStudyTime(id)]);
  const isReady = state.kind === "ready";
  if (!answers.length && !days.length && (isReady ? !state.progress.size : isEmpty[state.kind])) return <Nothing waiting={elsewhere && helpElsewhere(elsewhere)} />;

  const topics = isReady ? topicsOf(state.input.roadmaps, strengthsOf(answers, { today, timeZone }), state.lessons, toReview) : [];
  const review = toReview ?? { items: [], nextDue: null, reviewedToday: [] };
  const onReview: OnReview = {
    questions: review.items.filter((item) => item.kind === "question" && !item.isAnsweredToday).length,
    answeredToday: review.items.filter((item) => item.kind === "question" && item.isAnsweredToday).length,
    exercises: review.items.filter(({ kind }) => kind === "exercise").length,
    parked: parked.open + parked.answered,
    isPortionDone: isReady && planToday(review, state.choices.minutes).questions === 0,
  };
  const { text, href, name } = isReady ? whatHelps(topics, onReview, elsewhere) : withoutRoadmap[state.kind];
  return (
    <>
      <h1>Stats</h1>
      <p className="mt-5 mb-8 max-w-[38ch] text-xl leading-normal">{text}</p>
      <PrimaryLink href={href}>{name}</PrimaryLink>
      <div className="border-line mt-12 grid grid-cols-1 items-start gap-x-16 gap-y-14 border-t pt-10 md:grid-cols-[1.3fr_1fr]">
        {isReady && <StrengthList topics={topics} />}
        <div className="grid grid-cols-1 gap-y-14">
          <Held {...heldOf(answers, timeZone)} next={nextWords(onReview, review.nextDue, today)} />
          {isReady && <Layers input={state.input} />}
          <WeekChart weeks={minutesByWeek(days, today)} since={days[0]?.day ?? null} />
        </div>
      </div>
    </>
  );
}

interface Help {
  text: string;
  href: string;
  name: string;
}

/** What there is on Review, as Today counts it. */
interface OnReview {
  /** Not answered today. */
  questions: number;
  /** To review again, but on another day. */
  answeredToday: number;
  exercises: number;
  parked: number;
  isPortionDone: boolean;
}

const goToReview = { href: "/review", name: "Go to Review" };
const goToToday = { href: "/", name: "Go to Today" };
const enough = { ...goToToday, text: "That is enough review for today. What is left can wait." };

/** A quiz goes before an interview, as on Today. */
function helpElsewhere({ quiz, interview }: Waiting): Help | null {
  if (quiz) return quiz.questions.some(({ answer }) => answer) ? { href: "/quiz", name: "Go on", text: "You are in the middle of a quiz." } : { href: "/quiz", name: "Take the quiz", text: "A quiz is waiting." };
  if (!interview) return null;
  const { sentence, action } = describeOpen(interview);
  return { href: `/interview/${interview.id}`, name: action, text: `${sentence}.` };
}

/** Never says that nothing waits: Today may know of more, such as words that are only in the browser. */
function whatHelps(topics: readonly Topic[], { questions, answeredToday, exercises, parked, isPortionDone }: OnReview, elsewhere: Waiting | null): Help {
  const other = elsewhere && helpElsewhere(elsewhere);
  if (questions > 0 && isPortionDone) return other ?? enough;
  const weak = topics.filter(({ level }) => level === "weak");
  const next = weak.find(({ help, isDoneToday }) => help && !isDoneToday);
  if (next?.help) return { text: `“${next.title}” is worth another look.`, ...next.help };
  if (questions > 0) return { ...goToReview, text: questions === 1 ? "One question is ready to be answered again." : "Some questions are ready to be answered again." };
  if (other) return other;
  if (exercises > 0) return { ...goToReview, text: exercises === 1 ? "An exercise is waiting on Review." : "Some exercises are waiting on Review." };
  const closed = weak.find(({ help }) => !help);
  if (closed) return { ...fix, text: `“${closed.title}” is worth another look, but its lesson can’t be opened now.` };
  if (answeredToday > 0 || weak.length > 0) return enough;
  if (parked > 0) return { ...goToReview, text: parked === 1 ? "A parked question is on Review." : "Some parked questions are on Review." };
  const hasSaid = topics.some(({ level }) => level !== "too-early");
  return { ...goToToday, text: hasSaid ? "No topic is weak now." : "You have begun. With more answers you see here what holds." };
}

const isEmpty: Record<NoRoadmap["kind"], boolean> = { "no-vault": true, "no-roadmap": true, "broken-roadmap": false, "unreadable-vault": false };

const fix = { href: "/roadmap#vault", name: "See what to do" };
const withoutRoadmap: Record<NoRoadmap["kind"], Help> = {
  "no-vault": { ...fix, text: "Your vault is not connected, so topics and layers are not shown. Your answers are safe." },
  "no-roadmap": { ...fix, text: "The vault has no roadmap, so topics and layers are not shown. Your answers are safe." },
  "broken-roadmap": { ...fix, text: "The roadmap needs a fix, so topics and layers are not shown. Your answers are safe." },
  "unreadable-vault": { ...fix, text: "The vault could not be read, so topics and layers are not shown. Your answers are safe." },
};

/** Before the first answer. A quiz can wait already. */
function Nothing({ waiting }: { waiting: Help | null }) {
  return (
    <div className="grid items-center gap-x-12 gap-y-10 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>Stats</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">Here you will see what holds and what is worth another look. {waiting?.text ?? "It begins with your first lesson."}</p>
        <PrimaryLink href={waiting?.href ?? "/"}>{waiting?.name ?? "Go to Today"}</PrimaryLink>
      </div>
      <PathAhead className="w-full max-w-56 md:max-w-sm md:justify-self-center" />
    </div>
  );
}

function nextWords({ questions, answeredToday }: OnReview, nextDue: string | null, today: string): string {
  if (questions > 0) return questions === 1 ? "The first is ready on Review." : "The first are ready on Review.";
  if (answeredToday > 0) return "The first comes back tomorrow.";
  return nextDue === null ? "" : `The first comes back ${whenIs(nextDue, today)}.`;
}

function Held({ gotIt, total, next }: { gotIt: number; total: number; next: string }) {
  return (
    <section aria-labelledby="held">
      <h2 id="held" className="text-2xl font-semibold tracking-tight">What still holds</h2>
      {total > 0 ? (
        <>
          <p className="mt-3 text-xl">
            <span className="font-semibold">{inDigits(gotIt)}</span> of {count(total, "answer")} {total === 1 ? "was" : "were"} Got it
          </p>
          <Bar part={gotIt} all={total} className="mt-3 w-full" />
          <p className="text-muted mt-3 max-w-[56ch] text-base">When a question comes back on a later day, its first answer that day counts.</p>
        </>
      ) : (
        <p className="text-muted mt-3 max-w-[56ch]">No question has come back yet. {next}</p>
      )}
    </section>
  );
}

function Layers({ input }: { input: PlannerInput }) {
  return (
    <section aria-labelledby="layers">
      <h2 id="layers" className="text-2xl font-semibold tracking-tight">Progress by layer</h2>
      <p className="text-muted mt-2 text-base">Lessons done, of all nodes shown at {input.depth === "deep" ? "Deep" : "Job-ready"} depth.</p>
      {input.roadmaps.map((roadmap) => <RoadmapLayers key={roadmap.id} roadmap={roadmap} input={input} />)}
      {input.hasBrokenRoadmap && <p className="mt-6">Another roadmap needs a fix, so it is not here. <Link href="/roadmap#vault" className="inline-flex min-h-11 items-center underline underline-offset-4">See what to fix</Link></p>}
    </section>
  );
}

function RoadmapLayers({ roadmap, input }: { roadmap: Roadmap; input: PlannerInput }) {
  const { done, total, layers } = mapRoadmap(roadmap, input);
  const begun = layers.filter((layer) => layer.done > 0);
  const later = layers.filter((layer) => layer.done === 0);
  return (
    <div className="mt-6">
      <h3 dir="auto" className="text-lg font-semibold break-words">{roadmap.title}</h3>
      <p className="text-muted">{done} of {count(total, "lesson")} done</p>
      {begun.length > 0 && <LayerRows layers={begun} />}
      {later.length > 0 && (
        <Folded name={`${count(later.length, "layer")} still to come`}>
          <LayerRows layers={later} />
        </Folded>
      )}
    </div>
  );
}

function LayerRows({ layers }: { layers: readonly MappedLayer[] }) {
  return (
    <ul role="list" className="mt-3 grid gap-3">
      {layers.map(({ id, title, done, total }) => (
        <li key={id}>
          <div className="flex justify-between gap-4">
            <span dir="auto" className="min-w-0 break-words">{title}</span>
            <span className="text-muted shrink-0">{done} of {total}</span>
          </div>
          <Bar part={done} all={total} className="mt-1.5 w-full" />
        </li>
      ))}
    </ul>
  );
}

/** The numbers beside it say the same. */
function Bar({ part, all, className }: { part: number; all: number; className: string }) {
  return (
    <svg viewBox="0 0 100 4" preserveAspectRatio="none" className={`block h-1.5 rounded-full ${className}`} aria-hidden="true">
      <rect width="100" height="4" className="fill-line" />
      <rect width={(100 * part) / all} height="4" className="fill-result" />
    </svg>
  );
}

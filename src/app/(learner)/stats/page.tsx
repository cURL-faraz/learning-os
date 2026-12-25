import type { Metadata } from "next";
import Link from "next/link";
import { requireLearner } from "@/auth";
import type { Roadmap } from "@/content";
import { mapRoadmap, type MappedLayer, type PlannerInput } from "@/planner";
import { getAnswerHistory } from "@/progress";
import { heldOf, minutesByWeek, strengthsOf } from "@/stats";
import { getStudyTime } from "@/studytime";
import { PathAhead, PrimaryLink } from "@/ui";
import { count, inDigits } from "@/words";
import { getLearningState, getToReview, type NoRoadmap } from "../learning-state";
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
  const [state, review, answers, days] = await Promise.all([getLearningState(id), getToReview(id), getAnswerHistory(id), getStudyTime(id)]);
  const isReady = state.kind === "ready";
  if (!answers.length && !days.length && (isReady ? !state.progress.size : isEmpty[state.kind])) return <Nothing />;

  const topics = isReady ? topicsOf(state.input.roadmaps, strengthsOf(answers, timeZone), state.lessons, review) : [];
  const hasQuestions = review?.items.some(({ kind }) => kind === "question") ?? false;
  const { text, href, name } = isReady ? whatHelps(topics, hasQuestions) : withoutRoadmap[state.kind];
  return (
    <>
      <h1>Stats</h1>
      <p className="mt-5 mb-8 max-w-[38ch] text-xl leading-normal">{text}</p>
      <PrimaryLink href={href}>{name}</PrimaryLink>
      <div className="border-line mt-12 grid grid-cols-1 items-start gap-x-16 gap-y-14 border-t pt-10 md:grid-cols-[1.3fr_1fr]">
        {isReady && <StrengthList topics={topics} />}
        <div className="grid grid-cols-1 gap-y-14">
          <Held {...heldOf(answers, timeZone)} next={nextWords(hasQuestions, review?.nextDue ?? null, today)} />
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

function whatHelps(topics: readonly Topic[], hasQuestions: boolean): Help {
  const weak = topics.find(({ level, help }) => level === "weak" && help);
  if (weak?.help) return { text: `“${weak.title}” is worth another look.`, ...weak.help };
  const closed = topics.find(({ level }) => level === "weak");
  if (closed) return { ...fix, text: `“${closed.title}” is worth another look, but its lesson can’t be opened now.` };
  if (hasQuestions) return { text: "Some questions are ready to be answered again.", href: "/review", name: "Go to Review" };
  const hasSaid = topics.some(({ level }) => level !== "too-early");
  return { text: hasSaid ? "Nothing needs another look now." : "You have begun. With more answers you see here what holds.", href: "/", name: "Go to Today" };
}

const isEmpty: Record<NoRoadmap["kind"], boolean> = { "no-vault": true, "no-roadmap": true, "broken-roadmap": false, "unreadable-vault": false };

const fix = { href: "/roadmap#vault", name: "See what to do" };
const withoutRoadmap: Record<NoRoadmap["kind"], Help> = {
  "no-vault": { ...fix, text: "Your vault is not connected, so topics and layers are not shown. Your answers are safe." },
  "no-roadmap": { ...fix, text: "The vault has no roadmap, so topics and layers are not shown. Your answers are safe." },
  "broken-roadmap": { ...fix, text: "The roadmap needs a fix, so topics and layers are not shown. Your answers are safe." },
  "unreadable-vault": { ...fix, text: "The vault could not be read, so topics and layers are not shown. Your answers are safe." },
};

function Nothing() {
  return (
    <div className="grid items-center gap-x-12 gap-y-10 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>Stats</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">Here you will see what holds and what is worth another look. It begins with your first lesson.</p>
        <PrimaryLink href="/">Go to Today</PrimaryLink>
      </div>
      <PathAhead className="w-full max-w-56 md:max-w-sm md:justify-self-center" />
    </div>
  );
}

function nextWords(hasQuestions: boolean, nextDue: string | null, today: string): string {
  if (hasQuestions) return "The first are ready on Review.";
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
          <p className="text-muted mt-3 max-w-[56ch] text-base">Of all answers given a day or more after an earlier one to the same question.</p>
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

import type { Metadata } from "next";
import Link from "next/link";
import { requireLearner } from "@/auth";
import { mapRoadmap } from "@/planner";
import { PathAhead } from "@/ui";
import { getLearningState, type LearningState, type NoRoadmap } from "../learning-state";
import { getTimeZone } from "../today";
import { DepthSwitch } from "./depth-switch";
import { describeLayers } from "./describe";
import { RoadmapPath } from "./roadmap-path";
import { VaultAlert, VaultStatus } from "./vault-status";

export const metadata: Metadata = { title: "Roadmap" };

export default async function RoadmapPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const { id } = await requireLearner();
  const state = await getLearningState(id);
  return (
    <>
      {state.kind === "ready" ? <ShownRoadmap state={state} show={(await searchParams).show} /> : <Empty {...empty[state.kind]} />}
      <VaultStatus timeZone={await getTimeZone()} />
    </>
  );
}

function ShownRoadmap({ state, show }: { state: LearningState; show: string | string[] | undefined }) {
  const { roadmaps, depth } = state.input;
  const roadmap = roadmaps.find(({ id }) => id === show) ?? roadmaps[0];
  if (!roadmap) return null;
  const map = mapRoadmap(roadmap, state.input);
  return (
    <>
      <VaultAlert />
      {roadmaps.length > 1 && (
        <nav aria-label="Roadmaps" className="mb-4 flex flex-wrap gap-x-6">
          {roadmaps.map(({ id, title }) => (
            <Link
              key={id}
              href={`/roadmap?show=${id}`}
              aria-current={id === roadmap.id ? "true" : undefined}
              className="text-muted hover:text-ink aria-[current]:text-ink inline-flex min-h-11 min-w-11 items-center underline-offset-8 aria-[current]:underline"
            >
              {title}
            </Link>
          ))}
        </nav>
      )}
      <h1>{roadmap.title}</h1>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <Progress done={map.done} total={map.total} />
        <DepthSwitch depth={depth} />
      </div>
      {map.total > 0 ? (
        <RoadmapPath key={`${roadmap.id} ${depth}`} layers={describeLayers(map, state.lessons)} hereId={map.hereId} />
      ) : (
        <p className="text-muted mt-8 max-w-[46ch] text-xl leading-normal">
          {depth === "deep" ? "This roadmap has no nodes yet." : "This roadmap has no Job-ready nodes yet. Deep shows all there are."}
        </p>
      )}
    </>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex grow items-center gap-4 sm:grow-0">
      <p className="shrink-0 text-xl">
        <span className="font-semibold">{done}</span> of {total} lessons done
      </p>
      <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="h-1.5 w-40 min-w-0 grow rounded-full sm:grow-0" aria-hidden="true">
        <rect width="100" height="4" className="fill-line" />
        <rect width={total ? (100 * done) / total : 0} height="4" className="fill-result" />
      </svg>
    </div>
  );
}

const empty: Record<NoRoadmap["kind"], { title: string; text: string }> = {
  "no-vault": { title: "Roadmap", text: "Your roadmap will appear here once a vault is connected." },
  "no-roadmap": { title: "Roadmap", text: "There is no roadmap in the vault yet. It will appear here once there is one." },
  "broken-roadmap": { title: "Roadmap", text: "The roadmap can be shown once the mistakes below are fixed." },
  "unreadable-vault": { title: "Roadmap", text: "The vault could not be read, so there is no roadmap to show right now." },
};

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid items-center gap-x-12 gap-y-8 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>{title}</h1>
        <p className="text-muted mt-5 max-w-[46ch] text-xl leading-normal">{text}</p>
      </div>
      <PathAhead className="w-full max-w-48 md:max-w-xs md:justify-self-center" />
    </div>
  );
}

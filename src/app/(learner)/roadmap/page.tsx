import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { ContentError, ContentSourceError, getContentStatus, getRoadmaps, type Roadmap } from "@/content";
import { VaultStatus } from "./vault-status";

export const metadata: Metadata = { title: "Roadmap" };

export default async function RoadmapPage() {
  await requireLearner();
  const { summary, roadmaps } = await describe();
  return (
    <>
      <h1>Roadmap</h1>
      <p className="text-muted mt-5 max-w-[46ch] text-xl leading-normal">{summary}</p>
      {roadmaps.length > 0 && (
        <ul className="mt-6 grid gap-3">
          {roadmaps.map(({ id, title, layers }) => (
            <li key={id}>
              <span className="font-semibold">{title}</span>
              <br />
              <span className="text-muted">
                {count(layers.length, "layer")}, {count(layers.flatMap(({ nodes }) => nodes).length, "node")}
              </span>
            </li>
          ))}
        </ul>
      )}
      <VaultStatus />
    </>
  );
}

const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? "" : "s"}`;

async function describe(): Promise<{ summary: string; roadmaps: Roadmap[] }> {
  try {
    const roadmaps = await getRoadmaps();
    if (roadmaps.length) return { summary: "Found in the vault:", roadmaps };
    const summary = (await getContentStatus())
      ? "There is no roadmap in the vault yet. Its layers and nodes will appear here once there is one."
      : "Your roadmap will appear here once a vault is connected.";
    return { summary, roadmaps };
  } catch (error) {
    // The vault's own section below says what is wrong and how to fix it.
    if (error instanceof ContentError) return { summary: "No roadmap can be shown until its errors are fixed.", roadmaps: [] };
    if (error instanceof ContentSourceError) return { summary: "The roadmap could not be read.", roadmaps: [] };
    throw error;
  }
}

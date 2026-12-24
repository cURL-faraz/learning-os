import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { knownScenes } from "@/content";
import { getEnv } from "@/env";
import { SceneView } from "@/scenes";

export const metadata: Metadata = { title: "Example scene" };

/**
 * Shows a scene to the browser tests: the tokenizer with `text` from the address, or any `type` with all its `props` as JSON.
 * Off unless SHOW_EXAMPLES is "yes".
 */
export default async function ExampleScenePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLearner();
  if (!getEnv().SHOW_EXAMPLES) notFound();
  const { text, props, type = "tokenizer" } = await searchParams;
  const written: unknown = typeof props === "string" ? JSON.parse(props) : { text: typeof text === "string" ? text : "unbelievable" };
  const schema = Object.entries(knownScenes).find(([known]) => known === type)?.[1];
  if (!schema || typeof type !== "string") notFound();
  return (
    <>
      <h1 className="mb-6">What a model sees</h1>
      {/* About as wide as beside the text of a step. */}
      <div className="max-w-[35rem]">
        <SceneView scene={{ type, props: schema.parse(written) }} />
      </div>
    </>
  );
}

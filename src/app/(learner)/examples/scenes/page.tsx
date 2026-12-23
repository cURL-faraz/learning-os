import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { knownScenes } from "@/content";
import { getEnv } from "@/env";
import { SceneView } from "@/scenes";

export const metadata: Metadata = { title: "Example scene" };

/**
 * Shows the tokenizer scene to the browser tests, with `text` from the address, or with all its `props` as JSON.
 * Off unless SHOW_EXAMPLES is "yes".
 */
export default async function ExampleScenePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireLearner();
  if (!getEnv().SHOW_EXAMPLES) notFound();
  const { text, props } = await searchParams;
  const written: unknown = typeof props === "string" ? JSON.parse(props) : { text: typeof text === "string" ? text : "unbelievable" };
  return (
    <>
      <h1 className="mb-6">What a model sees</h1>
      {/* About as wide as beside the text of a step. */}
      <div className="max-w-[35rem]">
        <SceneView scene={{ type: "tokenizer", props: knownScenes.tokenizer.parse(written) }} />
      </div>
    </>
  );
}

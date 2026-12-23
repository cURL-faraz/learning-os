import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { getEnv } from "@/env";
import { SceneView } from "@/scenes";

export const metadata: Metadata = { title: "Example scene" };

/** Shows the tokenizer scene, with `text` from the address, to the browser tests. Off unless SHOW_EXAMPLES is "yes". */
export default async function ExampleScenePage({ searchParams }: { searchParams: Promise<{ text?: string | string[] }> }) {
  await requireLearner();
  if (!getEnv().SHOW_EXAMPLES) notFound();
  const { text } = await searchParams;
  return (
    <>
      <h1 className="mb-6">What a model sees</h1>
      {/* About as wide as beside the text of a step. */}
      <div className="max-w-[35rem]">
        <SceneView scene={{ type: "tokenizer", props: { text: typeof text === "string" ? text : "unbelievable" } }} />
      </div>
    </>
  );
}

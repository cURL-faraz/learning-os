import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { readBoard } from "@/boards";
import { getEnv } from "@/env";
import { ExampleStep } from "./example-step";

export const metadata: Metadata = { title: "Example board" };

const examples = ["agent-loop", "queue-flow", "two-searches"];

/** Shows the boards in fixtures/vault to the browser tests. Off unless SHOW_EXAMPLES is "yes". */
export default async function ExampleBoardPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLearner();
  const { id } = await params;
  if (!getEnv().SHOW_EXAMPLES || !examples.includes(id)) notFound();
  const result = readBoard(await readFile(path.join(process.cwd(), "fixtures/vault/Boards", `${id}.light.svg`), "utf8"));
  if (!result.ok) throw new Error(result.reason);
  return (
    <>
      <h1 className="mb-6">{result.board.title}</h1>
      <ExampleStep board={result.board} />
    </>
  );
}

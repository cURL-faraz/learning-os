import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { VaultStatus } from "./vault-status";

export const metadata: Metadata = { title: "Roadmap" };

export default async function RoadmapPage() {
  await requireLearner();
  return (
    <>
      <h1>Roadmap</h1>
      <p className="text-muted mt-5 max-w-[46ch] text-xl leading-normal">
        There is no roadmap yet. Its layers and nodes will appear here as a path once one is in the vault.
      </p>
      <VaultStatus />
    </>
  );
}

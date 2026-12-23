import type { Metadata } from "next";
import { requireLearner } from "@/auth";

export function generateMetadata(): Metadata {
  return { title: "A private title" };
}

export default async function Page() {
  await requireLearner();
  return <p>Private</p>;
}

import type { Metadata, Viewport } from "next";
import { requireLearner } from "@/auth";

export function generateMetadata(): Metadata {
  return { title: "A private title" };
}

export function generateViewport(): Viewport {
  return { themeColor: "black" };
}

export function generateStaticParams() {
  return [];
}

export default async function Page() {
  await requireLearner();
  return <p>Private</p>;
}

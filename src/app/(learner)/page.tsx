import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { PathAhead, PrimaryLink } from "@/ui";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  await requireLearner();
  return (
    <div className="grid gap-x-12 gap-y-10 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>Today</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">
          No lesson is ready yet. Your next one will be here, with one button to start it.
        </p>
        <PrimaryLink href="/roadmap">See the roadmap</PrimaryLink>
      </div>
      <PathAhead className="w-full max-w-56 md:max-w-sm md:justify-self-center" />
    </div>
  );
}

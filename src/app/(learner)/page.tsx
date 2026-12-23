import type { Metadata } from "next";
import { requireLearner } from "@/auth";
import { PathAhead, PrimaryLink } from "@/ui";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  await requireLearner();
  return (
    <div className="grid items-center gap-x-12 gap-y-10 md:grid-cols-[1fr_1.1fr]">
      <div>
        <h1>Today</h1>
        <p className="text-muted mt-5 mb-8 max-w-[38ch] text-xl leading-normal">
          There is no lesson to start yet. When there is, it will be here with one button.
        </p>
        <PrimaryLink href="/roadmap">See the roadmap</PrimaryLink>
      </div>
      <PathAhead className="w-full max-w-lg justify-self-center max-md:-order-1 max-md:max-w-72 max-md:justify-self-start" />
    </div>
  );
}

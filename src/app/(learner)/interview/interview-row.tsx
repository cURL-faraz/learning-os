import Link from "next/link";
import type { Interview } from "@/quiz";
import { count } from "@/words";

/** Where an open interview is: under its own heading, as a sentence without one, and what the link to it says. */
export function describeOpen({ state, endsAt, questions }: Interview, now = new Date()) {
  const toCompare = questions.filter(({ given, answer }) => given && !answer).length;
  if (state !== "running") return { text: `${count(toCompare, "answer")} to compare`, sentence: `Your mock interview has ${toCompare === 1 ? "an answer" : "answers"} to compare`, action: "Compare" };
  return now < endsAt
    ? { text: "The time is running", sentence: "Your mock interview is running", action: "Go on" }
    : { text: "Time is up. You can finish the answer you were at", sentence: "Time is up in your mock interview", action: "Finish it" };
}

/** One quiet line for an interview that is not finished. */
export function InterviewRow({ interview }: { interview: Interview }) {
  const { text, action } = describeOpen(interview);
  return (
    <section aria-labelledby="interview" className="border-line mt-12 border-t pt-8">
      <h2 id="interview" className="text-lg font-semibold">Mock interview</h2>
      <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-6">
        <span>{text}</span>
        <Link href={`/interview/${interview.id}`} prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-4">{action}</Link>
      </div>
    </section>
  );
}

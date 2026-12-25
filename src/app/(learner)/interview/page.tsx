import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireLearner } from "@/auth";
import { getInterviewOffer, getLeftInterviews, getOpenInterview } from "@/quiz";
import { PrimaryLink } from "@/ui";
import { ifVaultCanBeRead, readLessons, shelfFor } from "../learning-state";
import { describeTooFew } from "../quiz/too-few";
import { getLearnerDay } from "../today";
import { describeOpen, InterviewRow } from "./interview-row";
import { StartChoices } from "./start-choices";
import { WordsOfInterviews } from "./words-of-interviews";

export const metadata: Metadata = { title: "Mock interview" };

/** Goes to the one that is running. Without one: how long the next may take, or what is missing for it. */
export default async function InterviewPage() {
  const { id } = await requireLearner();
  const [shelf, day] = await Promise.all([shelfFor(id), getLearnerDay()]);
  const open = await getOpenInterview(id, undefined, shelf);
  if (open?.state === "running") redirect(`/interview/${open.id}`);
  const [offer, left] = await Promise.all([ifVaultCanBeRead(() => getInterviewOffer(id, readLessons, day, undefined, shelf)), getLeftInterviews(id, undefined, shelf)]);
  return (
    <>
      <h1>Mock interview</h1>
      {offer?.kind === "ready" ? (
        <>
          <p className="text-muted mt-5 max-w-[48ch] text-xl leading-normal">
            Questions from what you learned come one after another. When you are through or time is up, you compare your answers.
          </p>
          <h2 className="mt-10 text-2xl font-semibold tracking-tight">How long?</h2>
          <StartChoices questions={offer.questions} />
        </>
      ) : (
        <>
          <p className="text-muted mt-5 mb-8 max-w-[48ch] text-xl leading-normal">{offer ? describeTooFew(offer) : "The vault could not be read, so there are no questions now. Your progress is safe."}</p>
          {open ? <PrimaryLink href={`/interview/${open.id}`}>{describeOpen(open).action} your last answers</PrimaryLink> : <PrimaryLink href="/">Go to Today</PrimaryLink>}
        </>
      )}
      {open && offer?.kind === "ready" && <InterviewRow interview={open} />}
      <WordsOfInterviews left={left.map(({ id, questionId }) => ({ id, questionId }))} />
      <p className="border-line mt-12 border-t pt-4">
        <Link href="/quiz" prefetch={false} className="inline-flex min-h-12 items-center underline underline-offset-4">Go to the quiz</Link>
      </p>
    </>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { getEarlierQuizzes, getInterview } from "@/quiz";
import { StudyTimer } from "../../study-time/study-timer";
import { InterviewPlayer } from "../interview-player";
import { viewInterview } from "../interview-view";

export const metadata: Metadata = { title: "Mock interview" };

/** One interview at its own address: to take, to compare the answers of, or to read once that is done. */
export default async function OneInterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const learner = await requireLearner();
  const id = z.uuid().safeParse((await params).id).data;
  const interview = id === undefined ? null : await getInterview(learner.id, id);
  if (!interview) redirect("/interview");
  return (
    <>
      <InterviewPlayer key={interview.id} interview={await viewInterview(interview)} hasEarlier={(await getEarlierQuizzes(learner.id)).length > 0} />
      <StudyTimer kind="interview" />
    </>
  );
}

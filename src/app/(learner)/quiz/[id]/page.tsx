import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireLearner } from "@/auth";
import { getEarlierQuizzes, getQuiz } from "@/quiz";
import { StudyTimer } from "../../study-time/study-timer";
import { QuizPlayer } from "../quiz-player";
import { viewQuiz } from "../quiz-view";

export const metadata: Metadata = { title: "Quiz" };

/** One quiz at its own address: to take, to go on with, or to read once it is finished. */
export default async function OneQuizPage({ params }: { params: Promise<{ id: string }> }) {
  const learner = await requireLearner();
  const id = z.uuid().safeParse((await params).id).data;
  const quiz = id === undefined ? null : await getQuiz(learner.id, id);
  if (!quiz) redirect("/quiz");
  const earlier = await getEarlierQuizzes(learner.id);
  return (
    <>
      <QuizPlayer key={quiz.id} quiz={await viewQuiz(quiz)} known={[quiz.id, ...earlier.map(({ id }) => id)]} />
      <StudyTimer kind="quiz" />
    </>
  );
}

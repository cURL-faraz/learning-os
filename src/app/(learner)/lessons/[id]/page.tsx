import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { ContentError, ContentSourceError, getLesson } from "@/content";
import { getMarks } from "@/marks";
import { getOwnNotes } from "@/notes";
import { getLessonProgress } from "@/progress";
import { getAnswerProvider, getQuestions } from "@/questions";
import { PrimaryLink } from "@/ui";
import { StudyTimer } from "../../study-time/study-timer";
import { LessonPlayer } from "./lesson-player";
import { readStanding, viewLesson } from "./lesson-view";
import { readFirstStep, readSessionEnd } from "./session-end";

export const metadata: Metadata = { title: "Lesson" };

export default async function LessonPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ until?: string | string[]; step?: string | string[] }>;
}) {
  const learner = await requireLearner();
  const lesson = await readLesson((await params).id);
  if (typeof lesson === "string") {
    const { title, text, link } = unopened[lesson];
    return (
      <>
        <h1>{title}</h1>
        <p className="text-muted mt-5 mb-8 max-w-[46ch] text-xl leading-normal">{text}</p>
        <div className="flex flex-wrap items-center gap-6">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
          <Link href="/roadmap#vault" className="underline underline-offset-4">
            {link}
          </Link>
        </div>
      </>
    );
  }
  const progress = await getLessonProgress(learner.id, lesson);
  const { until, step } = await searchParams;
  const visited = readFirstStep(step, lesson.steps.length);
  const [marks, questions, ownNotes] = await Promise.all([getMarks(learner.id, lesson), getQuestions(learner.id, lesson), getOwnNotes(learner.id, lesson.id)]);
  return (
    <>
      <StudyTimer kind="lesson" />
      <LessonPlayer
        lesson={await viewLesson(lesson, progress.questions)}
        initial={visited ?? progress.step}
        marks={marks}
        parkedQuestions={questions}
        ownNotes={ownNotes}
        askName={getAnswerProvider()?.name ?? null}
        furthest={progress.furthestStep}
        visitUntil={visited === null ? null : progress.savedStep}
        sessionEnd={readSessionEnd(until, progress)}
        standing={await readStanding(learner.id, progress)}
      />
    </>
  );
}

const unopened = {
  "broken-lesson": {
    title: "This lesson can’t be opened",
    text: "Its file in the vault needs a fix. Your progress is safe.",
    link: "See what to fix",
  },
  "unreadable-vault": {
    title: "The vault could not be read",
    text: "Your progress is safe. Reading it again often helps.",
    link: "See what to do",
  },
};

/** The lesson, or why it cannot be opened. */
async function readLesson(id: string) {
  try {
    return (await getLesson(id)) ?? notFound();
  } catch (error) {
    if (error instanceof ContentError) return "broken-lesson";
    if (error instanceof ContentSourceError) return "unreadable-vault";
    throw error;
  }
}

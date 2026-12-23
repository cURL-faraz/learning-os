import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireLearner } from "@/auth";
import { ContentError, ContentSourceError, getLesson } from "@/content";
import { getLessonProgress } from "@/progress";
import { PrimaryLink } from "@/ui";
import { readSessionEnd } from "./session-end";
import { StepPlace } from "./step-place";

export const metadata: Metadata = { title: "Lesson" };

// Replaced by ticket 6, the lesson player. Until then it shows no content: only the title and the
// steps, so that starting, leaving and coming back already work.
export default async function LessonPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ until?: string | string[] }>;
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
  const sessionEnd = readSessionEnd((await searchParams).until, progress);
  return (
    <>
      <h1>{lesson.title}</h1>
      <StepPlace
        lessonId={lesson.id}
        titles={lesson.steps.map(({ title }) => title)}
        initial={progress.step}
        sessionEnd={sessionEnd}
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

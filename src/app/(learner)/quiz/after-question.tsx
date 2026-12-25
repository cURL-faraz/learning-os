import Link from "next/link";
import { storable } from "@/text";
import { TypedWords } from "./lost-words";
import type { QuizQuestionView } from "./quiz-view";
import { throwWordsAway, useKeptWords } from "./use-words";

/** What stands below a question that was answered: its lesson, and words that did not become its answer. */
export function AfterQuestion({ quizId, question: { id, kind, lesson, earlier } }: { quizId: string; question: QuizQuestionView }) {
  const left = useKeptWords("quiz", quizId, id);
  const isLeft = kind === "short" && left && storable(left).trim() !== earlier?.response[0]?.trim();
  return (
    <>
      {lesson && (
        <Link href={`/lessons/${lesson.id}`} className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4">
          <span>Open the lesson: <span dir="auto">{lesson.title}</span></span>
        </Link>
      )}
      {isLeft && (
        <div className="border-line mt-4 border-s-2 ps-4">
          <p className="text-muted mb-1">You also typed this, and it is not saved</p>
          <TypedWords words={left} onThrowAway={() => { throwWordsAway("quiz", quizId, id); }} />
        </div>
      )}
    </>
  );
}

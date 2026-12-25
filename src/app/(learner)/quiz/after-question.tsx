import Link from "next/link";
import type { QuizQuestionView } from "./quiz-view";
import { throwWordsAway, useKeptWords } from "./use-quiz-words";

/** What stands below a question that was answered: its lesson, and words that did not become its answer. */
export function AfterQuestion({ quizId, question: { id, kind, lesson } }: { quizId: string; question: QuizQuestionView }) {
  const left = useKeptWords(quizId, id);
  return (
    <>
      {lesson && (
        <Link href={`/lessons/${lesson.id}`} className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4">
          <span>Open the lesson: <span dir="auto">{lesson.title}</span></span>
        </Link>
      )}
      {kind === "short" && left && (
        <div className="border-line mt-4 border-s-2 ps-4">
          <p className="text-muted">You also typed this, and it is not saved</p>
          <p dir="auto" className="mt-1 break-words whitespace-pre-wrap">{left}</p>
          <button type="button" onClick={() => { throwWordsAway(quizId, id); }} className="text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4">
            Throw these words away
          </button>
        </div>
      )}
    </>
  );
}

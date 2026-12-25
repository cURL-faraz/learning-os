"use client";

import { dropDraft, quizOf, useQuizDrafts } from "../parked/drafts";

interface Props {
  /** The quizzes that can be opened. */
  known: readonly string[];
  /** The one on this page, with the questions that show their own words here, now or later. */
  here?: { quizId: string; questionIds: readonly string[] };
}

/** Words typed in a quiz that no page of a quiz has a place for any more, because it changed or is gone. */
export function LostWords({ known, here }: Props) {
  const lost = useQuizDrafts().filter((draft) => {
    const at = quizOf(draft);
    return at && (at.quizId === here?.quizId ? !here.questionIds.includes(at.questionId) : !known.includes(at.quizId));
  });
  if (!lost.length) return null;
  return (
    <section aria-labelledby="lost-words" className="border-line mt-12 max-w-[42rem] border-t pt-6">
      <h2 id="lost-words" className="text-lg font-semibold">Words you did not save</h2>
      <p className="text-muted mt-1">You typed them in a quiz, and their question is answered, changed or gone.</p>
      <ul role="list" className="mt-4 grid gap-4">
        {lost.map((draft) => (
          <li key={draft.id} className="border-line border-s-2 ps-4">
            <TypedWords words={draft.words} onThrowAway={() => { dropDraft(draft); }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TypedWords({ words, onThrowAway }: { words: string; onThrowAway: () => void }) {
  return (
    <>
      <p dir="auto" className="break-words whitespace-pre-wrap">{words}</p>
      <button type="button" onClick={onThrowAway} className="text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4">
        Throw these words away
      </button>
    </>
  );
}

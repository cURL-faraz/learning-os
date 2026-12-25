"use client";

import { useEffect, useState } from "react";
import { askedIn, useQuizDrafts } from "../parked/drafts";
import { WordsLeft } from "../quiz/lost-words";
import { forgetSavedWords } from "../quiz/saved-words";

/** Words typed in an interview that is over by now. Those for the question it was `left` at can still become its answer. */
export function WordsOfInterviews({ left }: { left: readonly { id: string; questionId: string }[] }) {
  const drafts = useQuizDrafts().filter((draft) => askedIn(draft)?.kind === "interview");
  // Until the server has said which are saved, nothing here calls them unsaved.
  const [isChecked, setChecked] = useState(false);
  useEffect(() => { void forgetSavedWords().then(() => { setChecked(true); }); }, []);
  return (
    <WordsLeft
      drafts={isChecked ? drafts : []}
      why="You typed them in a mock interview that is over."
      linkOf={(draft) => {
        const at = askedIn(draft);
        return left.some(({ id, questionId }) => id === at?.id && questionId === at.questionId) && at ? { href: `/interview/${at.id}`, name: "Finish this answer" } : null;
      }}
    />
  );
}

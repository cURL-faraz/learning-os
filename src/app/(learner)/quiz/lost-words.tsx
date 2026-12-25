"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { askedIn, dropDraft, useQuizDrafts, type Draft } from "../parked/drafts";

interface Props {
  /** The quizzes that can be opened. */
  known: readonly string[];
  /** The one on this page, with the questions that show their own words here, now or later. */
  here?: { quizId: string; questionIds: readonly string[] };
}

/** Words typed in a quiz that no page of a quiz has a place for any more, because it changed or is gone. */
export function LostWords({ known, here }: Props) {
  const lost = useQuizDrafts().filter((draft) => {
    const at = askedIn(draft);
    return at?.kind === "quiz" && (at.id === here?.quizId ? !here.questionIds.includes(at.questionId) : !known.includes(at.id));
  });
  return <WordsLeft drafts={lost} why="You typed them in a quiz, and their question is answered, changed or gone." />;
}

/** Nothing when there are none. */
export function WordsLeft({ drafts, why, linkOf }: { drafts: readonly Draft[]; why: string; /** Where the words can still be saved. */ linkOf?: (draft: Draft) => { href: string; name: string } | null }) {
  if (!drafts.length) return null;
  return (
    <section aria-labelledby="lost-words" className="border-line mt-12 max-w-[42rem] border-t pt-6">
      <h2 id="lost-words" className="text-lg font-semibold">Words you did not save</h2>
      <p className="text-muted mt-1">{why}</p>
      <ul role="list" className="mt-4 grid gap-4">
        {drafts.map((draft) => {
          const link = linkOf?.(draft);
          return (
            <li key={draft.id} className="border-line border-s-2 ps-4">
              <TypedWords words={draft.words} onThrowAway={() => { dropDraft(draft); }}>
                {link && <Link href={link.href} prefetch={false} className="inline-flex min-h-11 items-center underline underline-offset-4">{link.name}</Link>}
              </TypedWords>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TypedWords({ words, onThrowAway, children }: { words: string; onThrowAway: () => void; /** What else can be done with them. */ children?: ReactNode }) {
  return (
    <>
      <p dir="auto" className="break-words whitespace-pre-wrap">{words}</p>
      <div className="flex flex-wrap gap-x-6">
        {children}
        <button type="button" onClick={onThrowAway} className="text-muted hover:text-ink min-h-11 cursor-pointer underline underline-offset-4">
          Throw these words away
        </button>
      </div>
    </>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ParkedQuestion } from "@/questions";
import { count } from "@/words";
import { dropDraft, questionOf, useDrafts } from "./drafts";
import { isAnswered, ParkedCard } from "./parked-card";

interface Props {
  questions: ParkedQuestion[];
  /** Of the lessons that can be read, by id. */
  titles: Readonly<Record<string, string>>;
  askName: string | null;
}

/** All parked questions on Review. One that is answered here keeps its place until the page is opened again. */
export function ParkedList(props: Props) {
  const { titles, askName } = props;
  const [{ questions, from }, setShown] = useState({ questions: props.questions, from: props.questions });
  if (from !== props.questions) setShown({ questions: props.questions, from: props.questions });

  // The next screen may have been read before the last change was saved.
  const router = useRouter();
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => () => { void saving.current.then(() => { router.refresh(); }); }, [router]);
  const onSend = (sent: Promise<unknown>) => { saving.current = Promise.allSettled([saving.current, sent]); };

  const wasAnswered = new Set(from.filter(isAnswered).map(({ id }) => id));
  const open = questions.filter(({ id }) => !wasAnswered.has(id));
  const answered = questions.filter(({ id }) => wasAnswered.has(id));
  const heading = useRef<HTMLHeadingElement>(null);
  // Words that have no field on this page: not parked yet, or for a question that is gone.
  const known = new Set(questions.map(({ id }) => id));
  const loose = useDrafts().filter((one) => one.about ?? !known.has(questionOf(one) ?? ""));
  if (!from.length && !loose.length) return null;

  const show = (question: ParkedQuestion) => {
    const { id, lessonId, step } = question;
    const title = titles[lessonId];
    return (
      <li key={id} className="border-line border-t pt-5">
        <div className="text-muted mb-2 flex flex-wrap items-center justify-between gap-x-6">
          <span dir="auto" className="min-w-0">{title ?? lessonId}</span>
          {step !== null ? (
            <Link href={`/lessons/${lessonId}?step=${step + 1}`} aria-label={`Open step ${step + 1} of ${title ?? lessonId}`} className="text-ink inline-flex min-h-11 items-center underline underline-offset-4">
              Open step {step + 1}
            </Link>
          ) : (
            <span className="py-2">{title === undefined ? "This lesson can’t be opened" : "The text it is about has changed"}</span>
          )}
        </div>
        <ParkedCard
          question={question}
          askName={askName}
          onSend={onSend}
          onChange={(next) => {
            // Another card may have changed while this was on its way.
            setShown((now) => ({ ...now, questions: now.questions.flatMap((other) => (other.id !== id ? other : next ? { ...other, ...next } : [])) }));
            if (!next) heading.current?.focus();
          }}
        />
      </li>
    );
  };
  const left = open.filter((question) => !isAnswered(question)).length;
  return (
    <section aria-labelledby="parked-questions" className="mx-auto mt-14 max-w-[42rem]">
      <h2 ref={heading} id="parked-questions" tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">{questions.length ? "Your parked questions" : "Words you have not saved yet"}</h2>
      <p role="status" className="text-muted mt-1 empty:hidden">{left ? `${count(left, "open question")}.` : questions.length ? "None of them is open." : ""}</p>
      {loose.length > 0 && (
        <ul aria-label="Not saved yet" className="mt-6 grid grid-cols-1 gap-7">
          {loose.map((one) => (
            <li key={one.id} className="border-line grid grid-cols-1 gap-2 border-t pt-5">
              <p className="text-muted">
                {one.about ? "Typed in and not parked yet, in " : "Typed in for a question that is gone"}
                {one.about && <bdi>{one.about.lessonTitle}</bdi>}
              </p>
              <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">{one.words}</p>
              <div className="flex flex-wrap gap-x-6">
                {one.about && <Link href={`/lessons/${encodeURIComponent(one.about.lessonId)}`} className="inline-flex min-h-11 items-center underline underline-offset-4">Open the lesson</Link>}
                <button type="button" onClick={() => { dropDraft(one); }} className="hover:text-focus min-h-11 cursor-pointer underline underline-offset-4">Discard these words</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open.length > 0 && <ul className="mt-6 grid grid-cols-1 gap-7">{open.map(show)}</ul>}
      {answered.length > 0 && (
        <>
          <h3 className="mt-12 text-xl font-semibold">Answered</h3>
          <ul className="mt-5 grid grid-cols-1 gap-7">{answered.map(show)}</ul>
        </>
      )}
    </section>
  );
}

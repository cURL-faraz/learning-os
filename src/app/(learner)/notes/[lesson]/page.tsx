import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requireLearner } from "@/auth";
import { readForeignMarkdown } from "@/content";
import { getCheatSheet, getOwnNotes, type CheatSheet } from "@/notes";
import { CodeLines } from "@/runner";
import { PrimaryLink } from "@/ui";
import { count, meaningNames, resultNames } from "@/words";
import { readLessonsIfPossible } from "../../learning-state";
import { MarkIcon } from "../../lessons/[id]/marks/looks";
import { Prose } from "../../lessons/[id]/prose";
import { OwnNotes } from "./own-notes";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Cheat sheet" };

/** One lesson at a glance, for the minutes before it is needed. What is most useful comes first. */
export default async function CheatSheetPage({ params }: { params: Promise<{ lesson: string }> }) {
  const learner = await requireLearner();
  const { lesson: id } = await params;
  const sheet = await getCheatSheet(learner.id, id, readLessonsIfPossible);
  if (!sheet) {
    const lesson = (await readLessonsIfPossible([id])).get(id) ?? notFound();
    return (
      <>
        <h1 dir="auto">{lesson.title}</h1>
        <p className="text-muted mt-5 mb-8 max-w-[46ch] text-xl leading-normal">Its cheat sheet starts when you open the lesson.</p>
        <PrimaryLink href={`/lessons/${id}`}>Open the lesson</PrimaryLink>
      </>
    );
  }
  const saved = await getOwnNotes(learner.id, id);
  return <Sheet sheet={sheet} ownNotes={<OwnNotes lessonId={id} saved={saved} html={saved.text.trim() && readForeignMarkdown(saved.text, 2).html} />} />;
}

function Sheet({ sheet, ownNotes }: { sheet: CheatSheet; ownNotes: ReactNode }) {
  const { lessonId, title, hasLesson, outcome, keyPoints, highlights, questions, openQuestions, toReview, code } = sheet;
  const place = (step: number | null) => <Place lessonId={lessonId} hasLesson={hasLesson} step={step} />;
  return (
    <article className="mx-auto max-w-[42rem] wrap-anywhere">
      <p className="text-muted">Cheat sheet</p>
      <h1 dir="auto" className="mt-1 text-3xl sm:text-4xl">{title}</h1>
      {!hasLesson && <p className="mt-4">This lesson can’t be opened now. Your own part is all here.</p>}
      {outcome !== null && <p id="outcome" dir="auto" className="mt-4 scroll-mt-6 text-xl leading-normal">{outcome}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 print:hidden">
        <PrintButton />
        {hasLesson && <Link href={`/lessons/${lessonId}`} className="inline-flex min-h-12 items-center underline underline-offset-4">Open the lesson</Link>}
      </div>

      {keyPoints.length > 0 && (
        <Part id="key-points" name="Key points">
          <ul className="grid gap-3">
            {keyPoints.map((point, index) => (
              <li key={index} dir="auto" className="marker:text-muted ms-5 list-disc ps-1"><Prose html={readForeignMarkdown(point).html} /></li>
            ))}
          </ul>
        </Part>
      )}

      {highlights.length > 0 && (
        <Part id="highlights" name="Highlights">
          <div className="grid gap-7">
            {highlights.map(({ meaning, entries }) => (
              <section key={meaning} aria-labelledby={`meaning-${meaning}`}>
                <h3 id={`meaning-${meaning}`} className="flex items-center gap-2 font-semibold"><MarkIcon look={meaning} />{meaningNames[meaning]}</h3>
                <ul className="mt-3 grid grid-cols-1 gap-4">
                  {entries.map(({ id, quote, step }) => (
                    <li key={id} id={id} className="scroll-mt-6">
                      <blockquote dir="auto" className="border-edge border-s-2 ps-4 whitespace-pre-wrap">{quote}</blockquote>
                      <div className="ps-[calc(1rem+2px)]">{place(step)}</div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Part>
      )}

      <Part id="own-notes" name="Own notes" isEmpty={!sheet.ownNotes.trim()}>{ownNotes}</Part>

      {(questions.length > 0 || openQuestions > 0) && (
        <Part id="questions" name="Questions" isEmpty={questions.length === 0}>
          <div className="grid grid-cols-1 gap-8 print:block print:space-y-5">
            {questions.map(({ id, question, quote, ownAnswer, answer, step }) => (
              <section key={id} id={id} className="grid scroll-mt-6 grid-cols-1 gap-3 print:break-inside-avoid">
                <h3 dir="auto" className="text-lg leading-snug font-semibold whitespace-pre-wrap">{question}</h3>
                {quote && <blockquote dir="auto" className="text-muted border-line line-clamp-3 border-s-2 ps-3">{quote}</blockquote>}
                {ownAnswer !== null && <Named name="Your answer"><p dir="auto" className="whitespace-pre-wrap">{ownAnswer}</p></Named>}
                {answer && (
                  <Named name="Answer">
                    <Prose html={answer.html} />
                    {answer.sources.length > 0 && (
                      <ul className="mt-2 text-sm">
                        {answer.sources.map(({ title, url }, index) => (
                          <li key={index} dir="auto">
                            {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 underline underline-offset-4 print:min-h-0 print:py-0">{title}</a> : <span className="inline-block py-1">{title}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Named>
                )}
                {place(step)}
              </section>
            ))}
            {openQuestions > 0 && (
              <p className="text-muted print:hidden">
                {count(openQuestions, "question")} still open.{" "}
                <Link href="/review#parked-questions" className="text-ink inline-flex min-h-11 items-center underline underline-offset-4">Go to Review</Link>
              </p>
            )}
          </div>
        </Part>
      )}

      {toReview.length > 0 && (
        <Part id="to-review" name="Answers to review">
          <div className="grid grid-cols-1 gap-8 print:block print:space-y-5">
            {toReview.map(({ id, prompt, result, response, answer, explanation, step, isFromQuiz }) => (
              <section key={id} id={id} className="grid scroll-mt-6 grid-cols-1 gap-3 print:break-inside-avoid">
                <h3 dir="auto" className="text-lg leading-snug font-semibold whitespace-pre-wrap">{prompt}</h3>
                <Named name="The answer"><Texts texts={answer} /></Named>
                <p dir="auto" className="whitespace-pre-wrap">{explanation}</p>
                <Named name={`Your answer: ${resultNames[result].toLowerCase()}`}><Texts texts={response} /></Named>
                {isFromQuiz ? <p className="text-muted py-2 text-sm">From a quiz</p> : place(step)}
              </section>
            ))}
          </div>
        </Part>
      )}

      {code.length > 0 && (
        <Part id="your-code" name="Your code">
          <div className="grid grid-cols-1 gap-8 print:block print:space-y-5">
            {code.map(({ id, title, code, step }) => (
              <section key={id} id={id} className="scroll-mt-6 print:break-inside-avoid">
                <h3 dir="auto" className="mb-3 text-lg leading-snug font-semibold">{title}</h3>
                <CodeLines code={code} />
                {place(step)}
              </section>
            ))}
          </div>
        </Part>
      )}
    </article>
  );
}

/** One with nothing in it yet is not printed. */
function Part({ id, name, isEmpty = false, children }: { id: string; name: string; isEmpty?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-name`} id={id} className={`border-line mt-10 scroll-mt-6 border-t pt-6 print:mt-6 print:pt-4 ${isEmpty ? "print:hidden" : ""}`}>
      <h2 id={`${id}-name`} className="mb-4 text-2xl font-semibold tracking-tight">{name}</h2>
      {children}
    </section>
  );
}

function Named({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-muted text-sm">{name}</p>
      {children}
    </div>
  );
}

const Texts = ({ texts }: { texts: readonly string[] }) => texts.map((text, index) => <p key={index} dir="auto" className="whitespace-pre-wrap">{text}</p>);

function Place({ lessonId, hasLesson, step }: { lessonId: string; hasLesson: boolean; step: number | null }) {
  if (step === null) return hasLesson ? <p className="text-muted py-2 text-sm">Its text has changed.</p> : null;
  return (
    <Link href={`/lessons/${lessonId}?step=${step + 1}`} aria-label={`Step ${step + 1} of the lesson`} className="text-muted hover:text-ink inline-flex min-h-11 min-w-11 items-center text-sm underline underline-offset-4 print:min-h-0 print:no-underline">
      Step {step + 1}
    </Link>
  );
}

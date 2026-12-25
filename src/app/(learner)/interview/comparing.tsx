import Link from "next/link";
import { useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { PrimaryButton, PrimaryLink } from "@/ui";
import type { AnswerInput } from "../lessons/[id]/actions";
import { openQuestion, QuestionCard, type QuestionState } from "../lessons/[id]/question-card";
import { AfterQuestion } from "../quiz/after-question";
import { QuizEnd } from "../quiz/quiz-end";
import { compareGiven, judgeGiven } from "./actions";
import type { InterviewQuestionView, InterviewView } from "./interview-view";

interface Props {
  interview: InterviewView;
  take: (fresh: InterviewView) => void;
  look: () => Promise<boolean>;
  /** Gets the focus when the screen changes. */
  heading: RefObject<HTMLHeadingElement | null>;
  /** There are quizzes to look back at. */
  hasEarlier: boolean;
}

const link = "inline-flex min-h-12 items-center underline underline-offset-4";

/** After the interview: each answer beside the model answer, then how it went. */
export function Comparing({ interview, take, look, heading, hasEarlier }: Props) {
  const { id: interviewId, day, questions } = interview;
  const answers = questions.filter(({ given }) => given);
  const others = questions.filter(({ given }) => !given);
  /** The one the learner is at. It stays until they go on, also when it is compared. */
  const [heldId, setHeld] = useState<string | null>(null);
  const [states, setStates] = useState<Readonly<Record<string, QuestionState>>>({});
  /** Answers that were compared somewhere else, and otherwise, when this page sent its own. */
  const [overruled, setOverruled] = useState<readonly string[]>([]);
  const [change, setChange] = useState<"seen" | "failed" | null>(null);

  const question = answers.find(({ id }) => id === heldId) ?? answers.find(({ earlier }) => !earlier);
  const over = `Mock interview of ${day}`;
  if (!question && !answers.length) {
    return (
      <>
        <p className="text-muted">{over}</p>
        <h1 ref={heading} tabIndex={-1} className="mt-1 text-3xl outline-none sm:text-4xl">No answers this time</h1>
        <p className="text-muted mt-5 mb-8 text-xl leading-normal">That is fine. The questions can come again.</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <PrimaryLink href="/">Go to Today</PrimaryLink>
          <Link href="/interview" className={link}>Mock interview</Link>
        </div>
        <NotAnswered questions={others} />
      </>
    );
  }
  if (!question) {
    return (
      <QuizEnd quizId={interviewId} over={over} title="How it went" questions={answers} {...{ heading, hasEarlier }}>
        <NotAnswered questions={others} />
      </QuizEnd>
    );
  }

  const { id: questionId, given } = question;
  const state = states[questionId] ?? (question.earlier ? openQuestion(question) : { response: given ?? [] });
  const isLast = answers.every(({ id, earlier }) => earlier ?? id === questionId);
  const save = async ({ selfRating }: AnswerInput) => {
    setHeld(questionId);
    const fresh = await judgeGiven({ interviewId, questionId, selfRating });
    const saved = fresh?.questions.find(({ id }) => id === questionId)?.earlier;
    if (!fresh || !saved) return null;
    take(fresh);
    if (selfRating !== undefined && selfRating !== saved.feedback.result) setOverruled((all) => [...all, questionId]);
    return { ...saved.feedback, response: saved.response };
  };
  const goOn = () => {
    flushSync(() => { setHeld(null); });
    heading.current?.focus();
  };
  return (
    <>
      <p className="text-muted">{over}</p>
      <h1 className="mt-1 text-3xl sm:text-4xl">Compare your answers</h1>
      <h2 ref={heading} tabIndex={-1} className="text-muted mt-3 outline-none">Answer {answers.indexOf(question) + 1} of {answers.length}</h2>
      <div className="mt-6">
        <QuestionCard
          key={questionId}
          lessonId={question.lesson?.id ?? ""}
          question={question}
          state={state}
          onChange={(next) => {
            setHeld(questionId);
            setStates((all) => ({ ...all, [questionId]: next }));
          }}
          onSave={save}
          onCompare={() => compareGiven({ interviewId, questionId })}
          onLessonChanged={() => { setChange("seen"); }}
          canAnswerAgain={false}
          isFixed
        />
      </div>
      <p role="status">
        {overruled.includes(questionId) && <span className="mt-4 block">You compared this before. What you said then counts.</span>}
      </p>
      {state.feedback && (
        <>
          <AfterQuestion quizId={interviewId} question={question} />
          <div className="mt-6">
            <PrimaryButton onClick={goOn}>{isLast ? "See how it went" : "Next answer"}</PrimaryButton>
          </div>
        </>
      )}
      <div role="status">
        {change && (
          <div className="border-line mt-6 flex flex-wrap items-center gap-4 border-t py-3">
            <span>This interview has changed.{change === "failed" && " It could not be loaded just now."}</span>
            <PrimaryButton isQuiet onClick={() => { void look().then((isDone) => { setChange(isDone ? null : "failed"); }); }}>Open it again</PrimaryButton>
          </div>
        )}
      </div>
    </>
  );
}

/** Without their answers: they can come again. */
function NotAnswered({ questions }: { questions: readonly InterviewQuestionView[] }) {
  if (!questions.length) return null;
  return (
    <section aria-labelledby="not-answered" className="mt-12">
      <h2 id="not-answered" className="text-2xl font-semibold tracking-tight">Not answered</h2>
      <ul role="list" className="divide-line border-line mt-4 divide-y border-y">
        {questions.map(({ id, prompt, lesson }) => (
          <li key={id} className="py-3">
            <p dir="auto" className="break-words">{prompt}</p>
            {lesson && <Link href={`/lessons/${lesson.id}`} className="text-muted hover:text-ink inline-flex min-h-11 items-center underline underline-offset-4"><span dir="auto">{lesson.title}</span></Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { askedIn, dropSavedDrafts, placeOf, useQuizDrafts } from "../parked/drafts";
import { WordsLeft } from "../quiz/lost-words";
import { useComingBack } from "../quiz/use-coming-back";
import { useKeptWords } from "../quiz/use-words";
import { readInterview } from "./actions";
import { Asking } from "./asking";
import { Comparing } from "./comparing";
import type { InterviewView } from "./interview-view";

const order: readonly InterviewView["state"][] = ["running", "left", "ended"];

/** What was given or compared on any screen stays so, whichever reply comes last. */
function newer(old: InterviewView, fresh: InterviewView): InterviewView {
  const known = new Map(old.questions.map((question) => [question.id, question]));
  const last = old.now > fresh.now ? old : fresh;
  return {
    ...last,
    state: order.indexOf(old.state) > order.indexOf(fresh.state) ? old.state : fresh.state,
    questions: fresh.questions.map((one) => {
      const before = known.get(one.id);
      return { ...one, given: one.given === undefined ? before?.given : one.given, earlier: one.earlier ?? before?.earlier ?? null };
    }),
  };
}

/** Questions one after another without results, then each answer beside the model answer. It goes on where the learner was, on any device. */
export function InterviewPlayer({ interview: given, hasEarlier }: { interview: InterviewView; hasEarlier: boolean }) {
  const [{ interview, from }, setShown] = useState({ interview: given, from: given });
  if (from !== given) setShown({ interview: newer(interview, given), from: given });
  const take = (fresh: InterviewView) => { setShown((now) => ({ ...now, interview: newer(now.interview, fresh) })); };
  const { id, state, questions } = interview;

  const router = useRouter();
  /** False when it did not get through. Then everything stays, and it is tried again when the learner comes back. */
  const look = async (): Promise<boolean> => {
    try {
      const fresh = await readInterview({ interviewId: id });
      if (fresh) take(fresh);
      else router.replace("/interview");
      return true;
    } catch {
      return false;
    }
  };
  const isFinished = state !== "running" && questions.every(({ given, earlier }) => !given || earlier);
  useComingBack(look, !isFinished);
  const lookFirst = useRef(look);
  // The browser may have kept this page for its Back button, with the time it was then.
  useEffect(() => { void lookFirst.current(); }, []);

  // A reply can get lost after the answer was saved. Its words are no longer only here then.
  useEffect(() => {
    for (const { id: questionId, kind, given } of questions) if (kind === "short" && given) dropSavedDrafts(placeOf.interview(id, questionId), given[0] ?? "");
  }, [id, questions]);

  const next = questions.find(({ given }) => given === undefined);
  const kept = useKeptWords("interview", id, next?.id ?? "");
  // One that ended by itself still takes the words that were typed for its current question.
  const [isAsking, setAsking] = useState(false);
  const asked = state === "running" || (state === "left" && (kept || isAsking)) ? next : undefined;
  // Then the field stays, also when the learner empties it to write anew.
  if (asked && !isAsking) setAsking(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasAsked = asked !== undefined;
  const wasAsking = useRef(hasAsked);
  useEffect(() => {
    if (wasAsking.current && !hasAsked) heading.current?.focus();
    wasAsking.current = hasAsked;
  }, [hasAsked]);
  const left = useQuizDrafts().filter((draft) => {
    const at = askedIn(draft);
    return at?.kind === "interview" && at.id === id && at.questionId !== asked?.id;
  });
  return (
    <div className="mx-auto max-w-[42rem]">
      {asked ? <Asking {...{ interview, take, kept }} question={asked} /> : <Comparing {...{ interview, take, look, heading, hasEarlier }} />}
      <WordsLeft drafts={left} why="You typed them in this interview, and they are not one of its answers." />
    </div>
  );
}

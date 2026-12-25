import type { Interview } from "@/quiz";
import { viewQuestion } from "../lessons/[id]/lesson-view";
import { linkTo, type QuizQuestionView } from "../quiz/quiz-view";
import { shownDay } from "../quiz/shown-day";
import { localDay } from "../time-zone";
import { getTimeZone } from "../today";

export interface InterviewQuestionView extends QuizQuestionView {
  /** What was chosen or written. Null when it was left out, undefined when it was not dealt with. */
  given: string[] | null | undefined;
}

/** An interview as the browser gets it. Only a question that was compared has its answer with it. */
export interface InterviewView {
  id: string;
  /** Such as "5 January". */
  day: string;
  minutes: number;
  state: Interview["state"];
  /** Milliseconds, both by the server's clock, so that the page can tell how its own differs. */
  endsAt: number;
  now: number;
  questions: InterviewQuestionView[];
}

export async function viewInterview({ id, minutes, beganAt, endsAt, state, questions }: Interview): Promise<InterviewView> {
  return {
    id, minutes, state, day: shownDay(localDay(beganAt, await getTimeZone())), endsAt: endsAt.getTime(), now: Date.now(),
    questions: await Promise.all(questions.map(async ({ lessonId, question, given, answer }) => ({ ...viewQuestion(question, answer), given, lesson: await linkTo(lessonId) }))),
  };
}

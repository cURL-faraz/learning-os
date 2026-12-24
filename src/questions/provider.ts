import { getEnv } from "@/env";
import { telegram } from "./telegram";

/** All that a provider gets to know. */
export interface AskedQuestion {
  ref: string;
  question: string;
  /** Empty when it is about the whole step. */
  quote: string;
  lesson: { id: string; title: string };
  /** The number is counted from 1. It is null when the lesson no longer has the step. */
  step: { number: number | null; title: string };
}

/** The learner has to send the question: it is typed in at this address, and here to copy. */
export interface Handoff {
  url: string;
  /** All of it, however long. */
  text: string;
  /** Less than that is typed in, because an address cannot be so long. */
  isShortened: boolean;
}

/** Who answers a question. It gets one that is parked already, so nothing is lost when it fails. */
export interface AnswerProvider {
  /** As the learner knows it. */
  name: string;
  ask: (question: AskedQuestion) => Promise<Handoff>;
}

/** Null when none is set up: questions are then only parked. */
export function getAnswerProvider(): AnswerProvider | null {
  const { ASK_TELEGRAM_CHAT } = getEnv();
  return ASK_TELEGRAM_CHAT ? telegram(ASK_TELEGRAM_CHAT) : null;
}

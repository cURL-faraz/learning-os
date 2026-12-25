import type { AskedQuestion } from "./file";
import { parseQuestions } from "./quizzes";
import type { Shelf } from "./shelf";

/**
 * Questions of quizzes as the bank asked them, the latest first. A quiz that was never opened can still
 * change or go with its file, but what the learner was asked stays (ADR 13).
 */
export const copiesOn = ({ quizzes, interviews }: Shelf): AskedQuestion[] =>
  [...quizzes.map(({ questions, createdAt: at }) => ({ questions, at })), ...interviews.map(({ questions, beganAt: at }) => ({ questions, at }))]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .flatMap(({ questions }) => parseQuestions(questions).filter(({ source }) => source === "quiz"));

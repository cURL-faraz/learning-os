import "server-only";

// Parked questions: where they stand, their answers, and who can be asked. This module owns their table.
export {
  answerInOwnWords,
  countQuestions,
  getAllQuestions,
  getQuestion,
  getQuestions,
  parkQuestion,
  removeQuestion,
  rewordQuestion,
  type ParkedQuestion,
  type QuestionInput,
} from "./questions";
export { takeAnswer, type Answer, type Taken } from "./answers";
export { getAnswerProvider, type AnswerProvider, type AskedQuestion, type Handoff } from "./provider";

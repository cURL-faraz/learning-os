import "server-only";

// Quizzes: taking one in, which one to offer, taking part, and what was asked in them. This module owns
// their table. The answers are with all others, in `@/progress`.
export { getTodaysQuiz, isOfToday, takeQuiz, withdrawQuizzes, type Quiz, type QuizQuestion, type QuizTaken } from "./quizzes";
export {
  answerAgain,
  answerQuiz,
  getEarlierQuizzes,
  getModelAnswer,
  getModelAnswerAgain,
  getQuiz,
  getQuizQuestions,
  openQuiz,
  type AskedInQuiz,
  type EarlierQuiz,
  type QuizAnswer,
} from "./take-part";

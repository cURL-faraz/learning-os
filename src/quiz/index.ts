import "server-only";

// Quizzes and mock interviews: taking one in, making one from the bank, which one to offer, taking part, and what was asked in them. This module owns
// their tables. The answers are with all others, in `@/progress`.
export { getShelf, getTodaysQuiz, type Shelf } from "./shelf";
export { isOfToday, takeQuiz, withdrawQuizzes, type Quiz, type QuizQuestion, type QuizTaken } from "./quizzes";
export { getBankOffer, makeQuiz, type BankOffer, type ReadLessons } from "./bank";
export {
  compareGiven,
  getInterview,
  getLeftInterviews,
  getOpenInterview,
  giveAnswer,
  judgeGiven,
  type Interview,
  type InterviewQuestion,
  type LeftInterview,
} from "./interview";
export { getSavedWords, type AskedPlace } from "./saved-words";
export { getInterviewOffer, interviewMinutes, startInterview, type InterviewMinutes, type InterviewOffer } from "./start-interview";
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

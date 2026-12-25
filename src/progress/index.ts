import "server-only";

// What the learner did, kept by lesson id, so a node shared by two roadmaps counts in both. The
// caller passes the lesson as it is now; whether it is done is decided at each event and then stays. Where to go on in it is decided here too.
export {
  getAnswers,
  getLessonProgress,
  getProgress,
  progressOf,
  readLessonRows,
  recordAnswer,
  recordAttempt,
  recordSkip,
  recordSolutionOpened,
  recordStep,
  type EventOptions,
  type ExerciseProgress,
  type LessonProgress,
  type LessonRecord,
  type LessonStatus,
  type QuestionProgress,
} from "./lessons";
export { getEvidence, readSavedAnswers, type Evidence, type SavedAnswer } from "./evidence";
export { getAttempts, getPassingCode } from "./attempts";
export { answersIn, getAnswersTo, getInterviewAnswers, getQuizAnswers, recordQuestionAnswer } from "./quiz-answers";
export { getAnswerHistory, getReview, getSchedules, type AskedElsewhere, type Review, type ReviewItem } from "./review";
export { LessonChangedError, readResponse, type Answer } from "./answers";
export type { Place, ShownStep } from "./place";
export { chooseDepth, chooseTime, getChoices, timeChoices, type Choices, type Depth, type TimeChoice } from "./choices";

import "server-only";

// What the learner did, kept by lesson id, so a node shared by two roadmaps counts in both. The
// caller passes the lesson as it is now; whether it is done is decided at each event and then stays.
export {
  getLessonProgress,
  getProgress,
  recordAnswer,
  recordAttempt,
  recordSolutionOpened,
  recordStep,
  type Answer,
  type ExerciseProgress,
  type LessonProgress,
  type LessonRecord,
  type LessonStatus,
} from "./lessons";
export { stepOf } from "./place";
export { getStudyMinutes, localDay, recordStudyTime } from "./days";
export { chooseDepth, chooseTime, getChoices, timeChoices, type Choices, type Depth, type TimeChoice } from "./choices";

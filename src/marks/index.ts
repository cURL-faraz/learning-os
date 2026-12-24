import "server-only";

// What the learner put on a lesson's text. This module owns the anchors by quote (ADR 10) and their
// table. The page draws them; `@/text` counts the characters for both.
export { quoteFinder, type Place } from "./find";
export { finderFor, getAllMarks, getMarks, getStops, meanings, passStopMark, saveMarks, type Mark, type MarkInput, type Meaning } from "./marks";

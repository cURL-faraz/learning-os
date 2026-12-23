// What the app needs to show a board. Making boards is a separate job, done by `npm run boards`
// (command.ts); it is not exported, so the drawing library and the font reader stay out of the app.
export { readBoard, type Board, type BoardResult, type Stage } from "./read-board";
export { BoardViewer, nextLabel, unknownMoves, type BoardControls, type BoardMoves, type BoardPage } from "./viewer";

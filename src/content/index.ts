import "server-only";

// Reading content. An unknown id gives undefined, a broken file throws ContentError, and a vault
// that was never read throws ContentSourceError.
export {
  getBoard,
  getContentStatus,
  getLesson,
  getRoadmap,
  getRoadmaps,
  refreshContent,
  type ContentStatus,
} from "./store";
export { receivePush } from "./webhook";
export type { Board } from "./vault";

// Checking content, for the check command and tests.
export { checkVault, type VaultReport } from "./check";
export { parseLesson, type ParsedFile } from "./lesson";
export { parseRoadmap } from "./roadmap";
export { folderSource } from "./folder-source";
export { githubSource } from "./github-source";
export type { ContentSource, Snapshot } from "./snapshot";
export { ContentError, ContentSourceError, type Problem } from "./problems";
export * from "./schemas";

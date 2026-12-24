import "server-only";

// Reading content. An unknown id gives undefined, a broken file throws ContentError, and a vault
// that was never read throws ContentSourceError.
export {
  getBoard,
  getContentStatus,
  getLatestVault,
  getLesson,
  getRoadmap,
  getRoadmaps,
  getVaultNotes,
  refreshContent,
  type ContentStatus,
} from "./store";
export { receivePush, type ForeignPush } from "./webhook";
export type { Board } from "./vault";

// Checking content, for the check command and tests.
export { checkVault, type VaultReport } from "./check";
export { parseLesson } from "./lesson";
export type { ParsedFile } from "./parsed-file";
export { parseRoadmap } from "./roadmap";
export { folderSource } from "./folder-source";
export { githubSource } from "./github-source";
export { maxKilobytes, type ContentSource, type Snapshot } from "./snapshot";
export { ContentError, ContentSourceError, type Problem } from "./problems";

// Markdown that did not come from the vault.
export { readForeignMarkdown, type ForeignMarkdown } from "./foreign-markdown";
export { codeBlock, escapeMarkdown, quoteBlock, rewriteMarkdown } from "./write-markdown";

// The shape of content. Quizzes and scenes share these schemas.
export {
  boardReferenceSchema,
  exerciseSchema,
  knownScenes,
  layerSchema,
  lessonHeaderSchema,
  lessonSchema,
  nodeSchema,
  partSchema,
  questionSchema,
  roadmapSchema,
  sceneSchema,
  sourceSchema,
  stepSchema,
  type BoardReference,
  type Exercise,
  type Layer,
  type Lesson,
  type Part,
  type Question,
  type Roadmap,
  type RoadmapNode,
  type Scene,
  type SceneProps,
  type SceneTypes,
  type Source,
  type Step,
  type TokenizerGoal,
  type TokenizerGuess,
} from "./schemas";

// Reads a tree: an outline file the learner supplies. Text in, outline and report out; nothing here
// touches files, the network or the vault.
export { parseTree, type SkipReason, type Tree, type TreeLine } from "./tree";
export type { Outline, OutlineLayer, OutlineNode } from "./outline";
export type { StatedCount } from "./counts";
export type { TreeWarning } from "./wrapped";
export { TREE_LIMITS, TreeError } from "./input";
export { describeTree } from "./describe";
export { roadmapYaml } from "./roadmap-yaml";

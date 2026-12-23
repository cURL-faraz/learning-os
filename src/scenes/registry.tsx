import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { SceneProps } from "@/content";

const loading = () => <p className="text-muted">Getting the scene…</p>;

/** Each scene calls `onReady` once it shows what it is for, or that this could not be loaded. */
export interface SceneEvents {
  onReady?: (() => void) | undefined;
}

/** What draws each scene type. `knownScenes` in `@/content` decides which types there are. */
export const registry: { [Type in keyof SceneProps]: ComponentType<SceneProps[Type] & SceneEvents> } = {
  tokenizer: dynamic(() => import("./tokenizer/scene").then(({ TokenizerScene }) => TokenizerScene), { loading }),
};

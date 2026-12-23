import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { SceneProps } from "@/content";

const loading = () => <p className="text-muted">Getting the scene…</p>;

/** What draws each scene type. `knownScenes` in `@/content` decides which types there are. */
export const registry: { [Type in keyof SceneProps]: ComponentType<SceneProps[Type]> } = {
  tokenizer: dynamic(() => import("./tokenizer/scene").then(({ TokenizerScene }) => TokenizerScene), { loading }),
};

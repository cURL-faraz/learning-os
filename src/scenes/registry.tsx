import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { SceneProps } from "@/content";

const loading = () => <p className="text-muted">Getting the scene…</p>;

/** Each scene calls `onReady` once it shows what it is for, or that this could not be loaded. */
export interface SceneEvents {
  onReady?: (() => void) | undefined;
}

// Each scene is a file of its own, which the browser gets when the scene shows.
const Tokenizer = dynamic(() => import("./tokenizer/scene").then(({ TokenizerScene }) => TokenizerScene), { loading });
const CompareTexts = dynamic(() => import("./compare-texts/scene").then(({ CompareTextsScene }) => CompareTextsScene), { loading });
const HistoryCost = dynamic(() => import("./history-cost/scene").then(({ HistoryCostScene }) => HistoryCostScene), { loading });

/** What draws each scene type. `knownScenes` in `@/content` decides which types there are. */
export const registry: { [Type in keyof SceneProps]: (props: SceneProps[Type] & SceneEvents) => ReactNode } = {
  tokenizer: (props) => <Tokenizer {...props} />,
  "compare-texts": (props) => <CompareTexts {...props} />,
  "history-cost": (props) => <HistoryCost {...props} />,
};

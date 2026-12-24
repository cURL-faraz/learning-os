"use client";

import { useEffect } from "react";
import type { Scene, SceneProps } from "@/content";
import { registry, type SceneEvents } from "./registry";

type KnownScene = { [Type in keyof SceneProps]: { type: Type; props: SceneProps[Type] } }[keyof SceneProps];

/** Reading the lesson checked the props against the schema of this type, so only the type is left to look up. */
const isKnown = (scene: Scene): scene is KnownScene => Object.hasOwn(registry, scene.type);

/** Shows one scene of a lesson. */
export function SceneView({ scene, onReady }: { scene: Scene } & SceneEvents) {
  const isUnknown = !isKnown(scene);
  useEffect(() => {
    if (isUnknown) onReady?.();
  }, [isUnknown, onReady]);
  if (!isKnown(scene)) return <p>This scene cannot be shown: the app does not know the type “{scene.type}”.</p>;
  return draw(scene.type, scene.props, onReady);
}

/** Keeps the type of a scene and its props together, which a look-up by a union of types would not. */
function draw<Type extends keyof SceneProps>(type: Type, props: SceneProps[Type], onReady: SceneEvents["onReady"]) {
  return registry[type]({ ...props, onReady });
}

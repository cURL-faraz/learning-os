import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { knownScenes } from "@/content";
import { SceneView } from "./index";
import { registry } from "./registry";

test("the content check and the app know the same scene types", () => {
  expect(Object.keys(registry)).toEqual(Object.keys(knownScenes));
});

test.each(["dial", "constructor"])("a scene of the type %j says that the app does not know it", (type) => {
  expect(renderToStaticMarkup(<SceneView scene={{ type, props: {} }} />)).toContain(`does not know the type “${type}”`);
});

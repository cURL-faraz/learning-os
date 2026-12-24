import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { StepRail } from "./step-rail";

const looks = (step: number, furthest: number) => {
  const html = renderToStaticMarkup(<StepRail titles={["a", "b", "c", "d"]} step={step} furthest={furthest} onPick={() => undefined} />);
  return [...html.matchAll(/data-look="(\w+)"/g)].map(([, look]) => look);
};

test.each([
  ["going on", 2, 2, ["past", "past", "now", "ahead"]],
  ["after going back", 0, 2, ["now", "seen", "seen", "ahead"]],
  ["going back in a lesson seen to its end", 1, 3, ["past", "now", "seen", "seen"]],
  ["at the end", 3, 3, ["past", "past", "past", "now"]],
])("the slabs %s", (_, step, furthest, expected) => {
  expect(looks(step, furthest)).toEqual(expected);
});

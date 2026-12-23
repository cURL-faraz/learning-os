import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { RunDetails } from "./run-results";
import type { Run } from "./runner";

const passed = { passed: true, message: null, line: null, detail: null };
const run: Run = {
  ending: "time-limit",
  passed: false,
  durationMs: 10_000,
  tests: [passed, null, null],
  lastStarted: 1,
  problem: null,
  output: "",
  isOutputCut: false,
};

test.each(["time-limit", "crashed"] as const)("after %s, the test that was running did not finish", (ending) => {
  const html = renderToStaticMarkup(<RunDetails run={{ ...run, ending }} names={["one", "two", "three"]} />);
  const items = html.split("</li>").slice(0, 3).map((item) => item.replace(/<[^>]*>/g, ""));
  expect(items).toEqual(["one · passes", "two · did not finish", "three · did not run"]);
});

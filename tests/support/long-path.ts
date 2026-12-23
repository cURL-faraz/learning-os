import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** As many nodes as a real roadmap, 45 of them Job-ready. It shares the node `queues` with the practice path. */
export const LONG_PATH = { layers: 6, nodes: 127, jobReady: 45 };

const LONG_TITLES = [
  "with a title long enough to wrap",
  "whose title is so long that it takes three lines on a phone",
  "and an unbreakablecompoundwordthatiswiderthanaphone",
];
/** Every node of the first layers has a long title, so that long ones are neighbours; later ones now and then. */
const titleOf = (n: number, layer: number) =>
  `Sample topic number ${n}${layer < LONG_TITLES.length || n % 5 === 0 ? ` ${LONG_TITLES[layer % LONG_TITLES.length] ?? ""}` : ""}`;

/** A made-up roadmap. JSON is YAML too. */
export function longPath(): string {
  const layers = Array.from({ length: LONG_PATH.layers }, (_, l) => ({
    id: `layer-${l + 1}`,
    title: `Sample layer ${l + 1}`,
    nodes: Array.from({ length: LONG_PATH.nodes }, (_, n) => n)
      .filter((n) => n % LONG_PATH.layers === l)
      .map((n) => ({
        id: n === 0 ? "queues" : `topic-${n}`,
        title: n === 0 ? "Queues" : titleOf(n, l),
        ...(n === 0 && { lesson: "how-queues-work" }),
        depth: n < LONG_PATH.jobReady ? "job-ready" : "deep",
        minutes: 10 + (n % 4) * 10,
        difficulty: 1 + (n % 3),
        ...(n % 7 === 0 && { demand: 0.3 }),
        requires: n >= LONG_PATH.layers ? [n === LONG_PATH.layers ? "queues" : `topic-${n - LONG_PATH.layers}`] : [],
      })),
  }));
  return JSON.stringify({ id: "the-long-path", title: "The long path", layers }, null, 1);
}

/** The vault for browser tests: the fixtures, and the long roadmap after them. Returns its folder. */
export function writeBrowserVault(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "learning-os-e2e-"));
  cpSync("fixtures/vault", folder, { recursive: true });
  mkdirSync(path.join(folder, "Roadmaps"), { recursive: true });
  writeFileSync(path.join(folder, "Roadmaps/the-long-path.yaml"), longPath());
  return folder;
}

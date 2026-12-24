import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { rawColour } from "../lint/raw-colour.js";

const tokensFile = "src/app/tokens.css";
const tokens = new Map(
  [...readFileSync(tokensFile, "utf8").matchAll(/--color-([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(
    ([, name = "", light = "", dark = ""]) => [name, { light, dark }],
  ),
);

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
  const [dark = 0, light = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

const text = ["ink", "muted", "focus", "result", "agent", "boundary", "loop", "monitor"];
const pairs = [
  ...["paper", "surface"].flatMap((ground) => [
    ...text.map((name) => [name, ground, 4.5] as const),
    ["edge", ground, 3] as const,
  ]),
  ["on-focus", "focus", 4.5] as const,
  ["ink", "line", 4.5] as const,
  ...[1, 2, 3, 4].map((piece) => ["ink", `piece-${piece}`, 4.5] as const),
  ...["key-idea", "example", "confusing"].flatMap((look) => [
    ["ink", `${look}-soft`, 4.5] as const,
    ...[`${look}-soft`, "paper", "surface"].map((ground) => [look, ground, 3] as const),
  ]),
  ...["surface", "result-soft", "agent-soft", "store-soft"].map((ground) => ["board-ink", ground, 4.5] as const),
];

test.each(pairs)("%s on %s has contrast of at least %d in both themes", (front, back, least) => {
  const [a, b] = [tokens.get(front), tokens.get(back)];
  if (!a || !b) throw new Error(`Missing token: ${front} or ${back}`);
  expect(contrast(a.light, b.light)).toBeGreaterThanOrEqual(least);
  expect(contrast(a.dark, b.dark)).toBeGreaterThanOrEqual(least);
});

test("no other stylesheet has a raw colour", () => {
  const offenders = globSync("src/**/*.css")
    .filter((file) => file !== tokensFile)
    .filter((file) => rawColour.test(readFileSync(file, "utf8")));
  expect(offenders).toEqual([]);
});

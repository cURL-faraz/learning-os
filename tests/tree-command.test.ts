import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { writeVault } from "./support/vault";

const run = (script: string, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync("npm", ["run", "--silent", script, "--", ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};
const tree = "fixtures/trees/drawn.txt";

test("the command reports, writes a roadmap that passes the content check, and never overwrites", async () => {
  const vault = await writeVault({});
  const written = run("tree", tree, "--write", vault);
  expect(written).toMatchObject({ status: 0, stderr: "" });
  expect(written.stdout).toContain("4 layers, 10 nodes");
  expect(readdirSync(path.join(vault, "Roadmaps"))).toEqual(["practical-gardening.yaml"]);
  expect(run("content:check", vault)).toMatchObject({ status: 0, stdout: "1 file checked: 0 errors, 0 warnings.\n" });
  expect(run("tree", tree, "--write", vault)).toMatchObject({ status: 1, stdout: "" });
});

test("wrong use and unusable files end with a short message", () => {
  expect(run("tree")).toMatchObject({ status: 2, stderr: expect.stringMatching(/^Usage/) as string });
  expect(run("tree", "no-such-file.txt")).toMatchObject({ status: 1, stderr: expect.stringContaining("ENOENT") as string });
  expect(run("tree", process.execPath)).toMatchObject({ status: 1, stderr: expect.stringMatching(/^The file is larger/) as string });
});

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, symlinkSync } from "node:fs";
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

test("a roadmap is never written into a checkout of this public repo, nor through a linked folder", async () => {
  expect(run("tree", tree, "--write", "")).toMatchObject({ status: 2, stdout: "", stderr: expect.stringMatching(/^Usage/) as string });
  const outside = await writeVault({ "vault/empty": "", "checkout/package.json": '{ "name": "learning-os" }' });
  symlinkSync(process.cwd(), path.join(outside, "link"));
  mkdirSync(path.join(outside, "checkout/deep"));
  for (const target of [".", "fixtures", path.join(outside, "link"), path.join(outside, "link/fixtures"), path.join(outside, "checkout/deep")]) {
    expect(run("tree", tree, "--write", target), target).toMatchObject({ status: 1, stdout: "", stderr: expect.stringContaining("public repo") as string });
  }
  expect(existsSync("Roadmaps")).toBe(false);

  mkdirSync(path.join(outside, "elsewhere"));
  symlinkSync(path.join(outside, "elsewhere"), path.join(outside, "vault/Roadmaps"));
  expect(run("tree", tree, "--write", path.join(outside, "vault"))).toMatchObject({ status: 1, stderr: expect.stringContaining("symbolic link") as string });
  expect(readdirSync(path.join(outside, "elsewhere"))).toEqual([]);
});

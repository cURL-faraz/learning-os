import { createReadStream } from "node:fs";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { maxKilobytes, parseRoadmap } from "@/content";
import { describeTree, parseTree, roadmapYaml, TREE_LIMITS, TreeError } from "@/tree";

const USAGE = "Usage: npm run tree -- <file> [--write <vault path>]";

function readArguments() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: "string" } } });
    return positionals.length === 1 && values.write !== "" ? { file: positionals[0], vault: values.write } : undefined;
  } catch {
    return undefined;
  }
}

/** One byte more than allowed is enough to see that a file is too large. */
async function readStart(file: string): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(file, { end: TREE_LIMITS.bytes })) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** A reason not to write that the learner can act on. */
class Refusal extends Error {}

/** A roadmap is private, and this repo is public. Every folder above the target is checked. */
async function refuseCheckout(folder: string): Promise<void> {
  const manifest = await readFile(path.join(folder, "package.json"), "utf8").catch((error: unknown) => {
    if (codeOf(error) === "ENOENT") return "";
    throw error;
  });
  if (/"name"\s*:\s*"learning-os"/.test(manifest)) {
    throw new Refusal(`${folder} is a checkout of learning-os, a public repo. A roadmap is private: write it to the vault.`);
  }
  const parent = path.dirname(folder);
  if (parent !== folder) await refuseCheckout(parent);
}

async function run(file: string, vault: string | undefined): Promise<string> {
  const tree = parseTree(await readStart(file), { name: path.parse(file).name });
  const report = describeTree(tree);
  if (vault === undefined) return report;

  const target = path.join("Roadmaps", `${tree.outline.id}.yaml`);
  const yaml = roadmapYaml(tree.outline, { maxKilobytes: maxKilobytes(target) });
  const { problems } = parseRoadmap(yaml, target);
  if (problems.length) throw new Error(`The roadmap would not be valid: ${problems[0]?.message}`);
  const root = await realpath(vault);
  await refuseCheckout(root);
  // Not recursive, so that a mistyped vault path is an error.
  const folder = path.join(root, "Roadmaps");
  await mkdir(folder).catch((error: unknown) => {
    if (codeOf(error) !== "EEXIST") throw error;
  });
  if ((await lstat(folder)).isSymbolicLink()) {
    throw new Refusal(`${folder} is a symbolic link, so the roadmap could end up outside the vault. Use a real folder.`);
  }
  await writeFile(path.join(root, target), yaml, { flag: "wx" });
  return `${report}\n\nWritten to ${path.join(vault, target)}`;
}

const codeOf = (error: unknown) => (error instanceof Error && "code" in error ? error.code : undefined);

const wanted = readArguments();
if (!wanted?.file) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  try {
    process.stdout.write(`${await run(wanted.file, wanted.vault)}\n`);
  } catch (error) {
    if (!(error instanceof TreeError || error instanceof Refusal) && codeOf(error) === undefined) throw error;
    const exists = codeOf(error) === "EEXIST";
    console.error(`${error instanceof Error ? error.message : ""}${exists ? "\nRemove that roadmap first, or write to another folder." : ""}`);
    process.exitCode = 1;
  }
}

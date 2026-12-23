import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { maxKilobytes, parseRoadmap } from "@/content";
import { describeTree, parseTree, roadmapYaml, TREE_LIMITS, TreeError } from "@/tree";

const USAGE = "Usage: npm run tree -- <file> [--write <vault path>]";

function readArguments() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { write: { type: "string" } } });
    return positionals.length === 1 ? { file: positionals[0], vault: values.write } : undefined;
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

async function run(file: string, vault: string | undefined): Promise<string> {
  const tree = parseTree(await readStart(file), { name: path.parse(file).name });
  const report = describeTree(tree);
  if (vault === undefined) return report;

  const yaml = roadmapYaml(tree.outline);
  const target = path.join("Roadmaps", `${tree.outline.id}.yaml`);
  const { problems } = parseRoadmap(yaml, target);
  if (problems.length) throw new Error(`The roadmap would not be valid: ${problems[0]?.message}`);
  if (Buffer.byteLength(yaml) > maxKilobytes(target) * 1024) {
    throw new TreeError("too-large", `The roadmap would be larger than the ${maxKilobytes(target)} KB a vault file may have. Split the tree.`);
  }
  // Not recursive, so that a mistyped vault path is an error.
  await mkdir(path.join(vault, "Roadmaps")).catch((error: unknown) => {
    if (codeOf(error) !== "EEXIST") throw error;
  });
  await writeFile(path.join(vault, target), yaml, { flag: "wx" });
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
    if (!(error instanceof TreeError) && codeOf(error) === undefined) throw error;
    const exists = codeOf(error) === "EEXIST";
    console.error(`${error instanceof Error ? error.message : ""}${exists ? "\nRemove that roadmap first, or write to another folder." : ""}`);
    process.exitCode = 1;
  }
}

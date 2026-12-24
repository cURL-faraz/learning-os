import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const source = (name: string) => readFileSync(`src/runner/sandbox/${name}`, "utf8");
/** A JavaScript string that cannot end the script element it stands in. */
const quote = (text: string) => JSON.stringify(text).replaceAll("<", String.raw`\u003c`);

/**
 * The page of the sandbox (ADR 8): one inline script that holds the worker and the two Python files,
 * and the hash that lets this script, and no other, run.
 */
export function runnerFrame(): { html: string; scriptHash: string } {
  const script = `"use strict";
const WORKER_SOURCE = ${quote(source("worker.js"))};
const HARNESS_SOURCE = ${quote(source("harness.py") + source("tracer.py"))};
${source("frame.js")}`;
  return {
    html: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Python</title><script>${script}</script></html>\n`,
    scriptHash: createHash("sha256").update(script).digest("base64"),
  };
}

// Runs before `next build` and `next dev`: puts the sandbox and Python in public/runner. The big
// files come from the pinned npm package and must have the hashes that src/runner/python-files.json
// lists, so they are never committed and never fetched from anywhere else.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { runnerFrame } from "./runner-frame.ts";

interface PythonFiles {
  version: string;
  files: { name: string; bytes: number; sha256: string }[];
}
const { version, files } = JSON.parse(readFileSync("src/runner/python-files.json", "utf8")) as PythonFiles;
const target = "public/runner";
const folder = `${target}/pyodide-${version}`;

rmSync(target, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
for (const { name, bytes, sha256 } of files) {
  const content = readFileSync(`node_modules/pyodide/${name}`);
  const hash = createHash("sha256").update(content).digest("hex");
  if (hash !== sha256 || content.length !== bytes) {
    throw new Error(`pyodide/${name} is not the file of version ${version} listed in src/runner/python-files.json.`);
  }
  writeFileSync(`${folder}/${name}`, content);
}
writeFileSync(
  `${folder}/NOTICE.txt`,
  `Pyodide ${version}, unmodified. Mozilla Public License 2.0. Source: https://github.com/pyodide/pyodide/tree/${version}\nIt contains Python and its standard library, under the PSF License: https://docs.python.org/3/license.html\n`,
);
writeFileSync(`${target}/frame.html`, runnerFrame().html);

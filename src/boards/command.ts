// npm run boards -- <vault path>
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { generateBoard } from "./generate";

const ending = ".board.yaml";

/** Generates every board of a vault. A board with a problem keeps the files it had. */
async function generateAll(vault: string): Promise<boolean> {
  const folder = path.join(vault, "Boards");
  const inside = await readdir(folder).catch(() => undefined);
  if (!inside) {
    console.error(`${folder} is not a folder that can be read.`);
    return false;
  }
  const names = inside.filter((name) => name.endsWith(ending)).sort();
  if (!names.length) console.warn(`No ${ending} files in ${folder}.`);
  let isGood = true;
  for (const name of names) {
    const id = name.slice(0, -ending.length);
    const { files, problems } = generateBoard(await readFile(path.join(folder, name), "utf8"));
    if (files && files.id !== id) {
      problems.push({ element: "board", message: `has the id "${files.id}" in a file named "${id}".`, fix: "Make them the same." });
    }
    if (!files || problems.length) {
      isGood = false;
      for (const { element, message, fix } of problems) console.error(`Boards/${name}: ${element} ${message}\n  Fix: ${fix}`);
      continue;
    }
    await writeFile(path.join(folder, `${id}.excalidraw`), files.excalidraw);
    await writeFile(path.join(folder, `${id}.light.svg`), files.light);
    await writeFile(path.join(folder, `${id}.dark.svg`), files.dark);
    process.stdout.write(`Boards/${id}: .excalidraw, .light.svg, .dark.svg\n`);
  }
  return isGood;
}

const [vault] = process.argv.slice(2);
if (!vault) {
  console.error("Say which vault: npm run boards -- <vault path>");
  process.exitCode = 2;
} else if (!(await generateAll(vault))) process.exitCode = 1;

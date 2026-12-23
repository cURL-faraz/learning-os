import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { ContentSourceError } from "./problems";
import { decodeFile, finishSnapshot, isContentPath, vaultFolders, type ContentSource } from "./snapshot";

/** Reads the vault from disk. Links are not followed, so a link cannot lead outside the vault. */
export function folderSource(folder: string): ContentSource {
  const root = path.resolve(/* turbopackIgnore: true */ folder);
  const name = `folder ${root}`;
  return {
    name,
    async read() {
      const files = new Map<string, string>();
      try {
        const top = await readdir(root, { withFileTypes: true });
        for (const entry of top.filter((item) => item.isDirectory() && vaultFolders.includes(item.name))) {
          const inside = await readdir(path.join(root, entry.name), { recursive: true, withFileTypes: true });
          for (const file of inside.filter((item) => item.isFile())) {
            const absolute = path.join(file.parentPath, file.name);
            const relative = path.relative(root, absolute).split(path.sep).join("/");
            if (isContentPath(relative)) files.set(relative, decodeFile(await readFile(absolute), relative));
          }
        }
      } catch (error) {
        if (error instanceof ContentSourceError) throw error;
        const { code } = error as NodeJS.ErrnoException;
        throw new ContentSourceError(
          code === "ENOENT" ? `The ${name} does not exist.` : `The ${name} cannot be read (${code ?? "unknown error"}).`,
        );
      }
      const snapshot = finishSnapshot(`The ${name}`, "", files);
      const version = createHash("sha256").update(JSON.stringify([...snapshot.files])).digest("hex");
      return { ...snapshot, version };
    },
  };
}

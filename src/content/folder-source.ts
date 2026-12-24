import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { ContentSourceError } from "./problems";
import { notesFolder, SnapshotDraft, vaultFolders, type ContentSource } from "./snapshot";

/** In any case, so that a folder with a wrong name can be pointed out. */
const isVaultFolder = (name: string) => [...vaultFolders, notesFolder].some((folder) => folder.toLowerCase() === name.toLowerCase());

/** Reads the vault from disk. Links are not followed, so a link cannot lead outside the vault. */
export function folderSource(folder: string): ContentSource {
  const root = path.resolve(/* turbopackIgnore: true */ folder);
  const name = `folder ${root}`;
  return {
    name,
    async read() {
      const draft = new SnapshotDraft(name);
      try {
        const top = await readdir(root, { withFileTypes: true });
        for (const entry of top.filter((item) => item.isDirectory() && isVaultFolder(item.name))) {
          const inside = await readdir(path.join(root, entry.name), { recursive: true, withFileTypes: true });
          for (const file of inside.filter((item) => item.isFile())) {
            const absolute = path.join(file.parentPath, file.name);
            const relative = path.relative(root, absolute).split(path.sep).join("/");
            if (draft.wants(relative, (await stat(absolute)).size)) draft.add(relative, await readFile(absolute));
          }
        }
      } catch (error) {
        if (error instanceof ContentSourceError) throw error;
        const { code } = error as NodeJS.ErrnoException;
        throw new ContentSourceError(
          code === "ENOENT" ? `The ${name} does not exist.` : `The ${name} cannot be read (${code ?? "unknown error"}).`,
        );
      }
      return draft.finish((everything) => createHash("sha256").update(everything).digest("hex"));
    },
  };
}

import { createHash } from "node:crypto";
import { z } from "zod";
import { mayWrite, type Target } from "./paths";

const TIMEOUT_MS = 20_000;
const MAX_TRIES = 5;
const PARALLEL = 4;
const LONGEST_WAIT_MS = 3_600_000;

/** GitHub did not do what was asked. The message is for the learner: it never holds the token, an address or a file's text. */
export class SyncError extends Error {
  constructor(
    message: string,
    /** When it makes sense to ask again. */
    readonly retryAt?: Date,
    /** Set when GitHub refused this one request. It may still allow others. */
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Another instance took over. It does the rest, so this is no failure to tell. */
export class LostHoldError extends Error {}

export interface FileToWrite {
  path: string;
  text: string;
  /** Says that a file which differs still says the same, so that it stays as it is. */
  isSame?: (current: string) => boolean;
}

export interface Entry {
  path: string;
  sha: string;
  size: number;
  isFile: boolean;
  isFolder: boolean;
}

export interface Repository {
  /** The latest commit. */
  head: () => Promise<{ commit: string; tree: string }>;
  list: (tree: string) => Promise<Entry[]>;
  download: (sha: string) => Promise<Uint8Array>;
  /**
   * Makes the files what they should be, in one commit on top of the latest. Without a difference there is no
   * commit. `stillMayWrite` is asked just before each try to add it, so that an old run never undoes a newer one.
   */
  write: (files: readonly FileToWrite[], message: string, stillMayWrite?: () => Promise<boolean>) => Promise<{ hasWritten: boolean }>;
}

const shaSchema = z.string().regex(/^[\da-f]{40,64}$/);
const headSchema = z.object({ commit: z.object({ sha: shaSchema, commit: z.object({ tree: z.object({ sha: shaSchema }) }) }) });
const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), mode: z.string(), type: z.string(), sha: z.string(), size: z.number().optional() })),
});
const madeSchema = z.object({ sha: shaSchema });

/** The hash git gives a file with this text. */
export function blobHash(text: string): string {
  const bytes = Buffer.from(text);
  return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

/** GitHub says when to come back in one of two headers. */
function comeBackAt(headers: Headers): Date {
  const seconds = Number(headers.get("retry-after"));
  const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
  const wait = seconds > 0 ? seconds * 1000 : reset > Date.now() ? reset - Date.now() : 60_000;
  return new Date(Date.now() + Math.min(wait, LONGEST_WAIT_MS));
}

export function openRepository(options: { target: Target; repository: string; branch: string; token: string }): Repository {
  const { target, repository, branch, token } = options;
  const name = target === "vault" ? "the vault" : "the exchange";

  /** Gives the answer when it is good, or when `accept` lists its status. */
  async function ask(method: "GET" | "POST" | "PATCH", path: string, { body, raw, accept = [] }: { body?: unknown; raw?: boolean; accept?: number[] } = {}): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
        method,
        headers: {
          accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "user-agent": "learning-os",
          "x-github-api-version": "2022-11-28",
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // The cause is left out on purpose: it can quote request headers, and so the token.
      throw new SyncError(`GitHub could not be reached for ${name}.`);
    }
    const { status, headers } = response;
    if (response.ok || accept.includes(status)) return response;
    // One of the limits is only named in the text of the answer.
    const isLimit = async () => headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(await response.text().catch(() => ""));
    if (status === 429 || (status === 403 && (await isLimit()))) {
      throw new SyncError("GitHub takes no more requests for now. The app tries again later.", comeBackAt(headers));
    }
    if (status === 401) throw new SyncError("The token for writing notes is wrong or has expired (NOTES_WRITE_TOKEN).");
    if (status === 403 || status === 404) {
      throw new SyncError(`The token for writing notes has no access to ${name}, or the repository or its branch does not exist.`, undefined, status);
    }
    if (status >= 300 && status < 400) throw new SyncError(`The repository of ${name} has a new name. Correct it in the app's settings.`);
    throw new SyncError(`GitHub refused the request for ${name} (status ${status}).`, undefined, status);
  }

  async function read<S extends z.ZodType>(response: Response, schema: S): Promise<z.output<S>> {
    const result = schema.safeParse(await response.json().catch(() => undefined));
    if (!result.success) throw new SyncError(`GitHub sent an unexpected answer for ${name}.`);
    return result.data;
  }

  async function head() {
    const { commit } = await read(await ask("GET", `branches/${encodeURIComponent(branch)}`), headSchema);
    return { commit: commit.sha, tree: commit.commit.tree.sha };
  }

  async function list(tree: string): Promise<Entry[]> {
    const listing = await read(await ask("GET", `git/trees/${tree}?recursive=1`), treeSchema);
    if (listing.truncated) throw new SyncError(`There are too many files in ${name} to list.`);
    // Mode 100… is a regular file; a link or a submodule is neither that nor a folder.
    return listing.tree.map(({ path, mode, type, sha, size }) => ({ path, sha, size: size ?? 0, isFile: mode.startsWith("100"), isFolder: type === "tree" }));
  }

  async function download(sha: string): Promise<Uint8Array> {
    const response = await ask("GET", `git/blobs/${encodeURIComponent(sha)}`, { raw: true });
    const bytes = await response.arrayBuffer().catch(() => {
      throw new SyncError(`GitHub stopped while sending a file of ${name}.`);
    });
    return new Uint8Array(bytes);
  }

  /** Those that are not in the repository as they should be. */
  async function findChanged(files: readonly FileToWrite[], tree: string): Promise<FileToWrite[]> {
    const entries = new Map((await list(tree)).map((entry) => [entry.path, entry]));
    const changed: FileToWrite[] = [];
    for (const file of files) {
      const parents = file.path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"));
      const there = entries.get(file.path);
      // Writing would put a file in place of it, and what it was would be gone.
      if ((there && !there.isFile) || parents.some((path) => entries.get(path)?.isFolder === false)) {
        throw new SyncError(`In ${name}, something else is in the place of ${file.path}. Move it away.`);
      }
      if (there?.sha === blobHash(file.text)) continue;
      if (there && file.isSame && there.size < 5_000_000 && file.isSame(Buffer.from(await download(there.sha)).toString("utf8"))) continue;
      changed.push(file);
    }
    return changed;
  }

  return {
    head,
    list,
    download,
    async write(files, message, stillMayWrite = () => Promise.resolve(true)) {
      for (const { path } of files) if (!mayWrite(target, path)) throw new Error("The app may not write this file.");
      if (!files.length) return { hasWritten: false };
      let latest = await head();
      for (let tries = 0; tries < MAX_TRIES; tries++) {
        const changed = await findChanged(files, latest.tree);
        if (!changed.length) return { hasWritten: false };
        const made: { path: string; mode: string; type: string; sha: string }[] = [];
        const queue = changed.values();
        const work = async () => {
          for (const { path, text } of queue) {
            const { sha } = await read(await ask("POST", "git/blobs", { body: { content: text, encoding: "utf-8" } }), madeSchema);
            made.push({ path, mode: "100644", type: "blob", sha });
          }
        };
        await Promise.all(Array.from({ length: PARALLEL }, work));
        // On top of the latest tree: every file that is not named stays as it is.
        const tree = await read(await ask("POST", "git/trees", { body: { base_tree: latest.tree, tree: made } }), madeSchema);
        const commit = await read(await ask("POST", "git/commits", { body: { message, tree: tree.sha, parents: [latest.commit] } }), madeSchema);
        if (!(await stillMayWrite())) throw new LostHoldError();
        const moved = await ask("PATCH", `git/refs/heads/${encodeURIComponent(branch)}`, { body: { sha: commit.sha, force: false }, accept: [409, 422] });
        if (moved.ok) return { hasWritten: true };
        // Someone else pushed in between: begin again from what they made.
        const now = await head();
        if (now.commit === latest.commit) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          const again = await head();
          if (again.commit === latest.commit) throw new SyncError(`GitHub does not let the app add a commit to ${name}. Is its branch protected?`);
          latest = again;
        } else latest = now;
      }
      throw new SyncError(`Someone else keeps changing ${name}. The app tries again later.`);
    },
  };
}

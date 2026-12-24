import { createHash } from "node:crypto";
import { z } from "zod";
import { ContentSourceError } from "./problems";
import { SnapshotDraft, type ContentSource } from "./snapshot";

const branchSchema = z.object({
  commit: z.object({ sha: z.string(), commit: z.object({ tree: z.object({ sha: z.string() }) }) }),
});
const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), mode: z.string(), sha: z.string(), size: z.number().optional() })),
});
const PARALLEL = 8;
const TIMEOUT_MS = 20_000;

/**
 * Reads the vault from a private repository. One commit is looked up first and everything else is
 * asked for by its hash, so files from two commits never mix. Only changed files are downloaded.
 */
export function githubSource(options: { repository: string; branch: string; token: string }): ContentSource {
  const { repository, branch, token } = options;
  const name = `repository ${repository}, branch ${branch}`;

  async function get(what: string, path: string, accept = "application/vnd.github+json"): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`https://api.github.com/repos/${repository}/${path}`, {
        headers: {
          accept,
          authorization: `Bearer ${token}`,
          "user-agent": "learning-os",
          "x-github-api-version": "2022-11-28",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // The cause is left out on purpose: it can quote request headers, and so the token.
      throw new ContentSourceError(`GitHub could not be reached while reading ${what} of the ${name}.`);
    }
    if (response.ok) return response;
    const limited = response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0";
    const reason = limited
      ? "the request limit is used up, try again later"
      : response.status === 401
        ? "the read token is wrong or has expired"
        : response.status === 403 || response.status === 404
          ? "it does not exist or the read token has no access to it"
          : `status ${response.status}`;
    throw new ContentSourceError(`GitHub refused ${what} of the ${name}: ${reason}.`);
  }

  async function getJson<S extends z.ZodType>(what: string, path: string, schema: S): Promise<z.output<S>> {
    const response = await get(what, path);
    const result = schema.safeParse(await response.json().catch(() => undefined));
    if (!result.success) throw new ContentSourceError(`GitHub sent an unexpected answer for ${what} of the ${name}.`);
    return result.data;
  }

  async function download(sha: string, path: string): Promise<Uint8Array> {
    const response = await get(path, `git/blobs/${sha}`, "application/vnd.github.raw+json");
    const bytes = await response.arrayBuffer().catch(() => {
      throw new ContentSourceError(`GitHub stopped while sending ${path} of the ${name}.`);
    });
    return new Uint8Array(bytes);
  }

  return {
    name,
    async read(previous) {
      const { commit } = await getJson("the latest commit", `branches/${encodeURIComponent(branch)}`, branchSchema);
      const listing = await getJson("the file list", `git/trees/${commit.commit.tree.sha}?recursive=1`, treeSchema);
      if (listing.truncated) throw new ContentSourceError(`The ${name} has too many files to list.`);

      const known = new Map([...(previous?.files.values() ?? []), ...(previous?.notes.values() ?? [])].map((text) => [blobHash(text), text]));
      const draft = new SnapshotDraft(name);
      // Mode 100… is a regular file; links and submodules are left out. The list has each file's
      // size, so one that is too large is refused before it is downloaded.
      const wanted = listing.tree.filter(
        ({ path, mode, size }) => mode.startsWith("100") && draft.wants(path, size ?? 0),
      );
      const queue = wanted.values();
      const work = async () => {
        for (const { path, sha } of queue) draft.add(path, known.get(sha) ?? (await download(sha, path)));
      };
      await Promise.all(Array.from({ length: PARALLEL }, work));
      return draft.finish(commit.sha);
    },
  };
}

/** The hash git gives a file with this text. */
function blobHash(text: string): string {
  const bytes = Buffer.from(text);
  return createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
}

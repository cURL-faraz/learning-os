import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";

/** Path to content. A `{ linkTo }` is a symbolic link to that target. */
export type VaultFiles = Record<string, string | Uint8Array | { linkTo: string }>;

const isLink = (content: VaultFiles[string]): content is { linkTo: string } =>
  typeof content === "object" && "linkTo" in content;

/** Writes a vault for the running test, into a new folder or in place of an earlier one. */
export async function writeVault(files: VaultFiles, folder?: string): Promise<string> {
  const root = folder ?? (await mkdtemp(path.join(tmpdir(), "learning-os-vault-")));
  const clear = () => rm(root, { recursive: true, force: true });
  if (folder) await clear();
  else onTestFinished(clear);
  await mkdir(root, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    await mkdir(path.dirname(target), { recursive: true });
    if (isLink(content)) await symlink(content.linkTo, target);
    else await writeFile(target, content);
  }
  return root;
}

const sha1 = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");

/** Stands in for `fetch` to GitHub's API, holding one private repository with a `main` branch. */
export class FakeGitHub {
  static readonly token = "github_pat_test_token";
  readonly requests: string[] = [];
  /** Set to make requests whose address contains `match` fail. */
  failure: { match: string; respond: () => Response } | undefined;
  #commits = new Map<string, VaultFiles>();
  #head = "";

  constructor(files: VaultFiles) {
    this.push(files);
  }

  push(files: VaultFiles): string {
    this.#head = createHash("sha1").update(`${this.#commits.size}`).digest("hex");
    this.#commits.set(this.#head, files);
    return this.#head;
  }

  fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(init?.headers);
    const { pathname } = new URL(url);
    this.requests.push(pathname);
    if (this.failure && pathname.includes(this.failure.match)) {
      // `async`, so a thrown error becomes a failed request.
      return (async () => Promise.resolve(this.failure?.respond() ?? Response.error()))();
    }
    return Promise.resolve(this.#answer(pathname, headers));
  };

  #answer(pathname: string, headers: Headers): Response {
    if (headers.get("authorization") !== `Bearer ${FakeGitHub.token}`) return new Response("{}", { status: 401 });
    const [, kind = "", rest = ""] = /^\/repos\/someone\/vault\/(branches|git\/trees|git\/blobs)\/(.+)$/.exec(pathname) ?? [];
    const blobs = [...this.#commits].flatMap(([commit, files]) =>
      Object.entries(files).map(([name, content]) => {
        const bytes = Buffer.from(isLink(content) ? content.linkTo : content);
        return { commit, path: name, mode: isLink(content) ? "120000" : "100644", sha: sha1(bytes), bytes };
      }),
    );
    if (kind === "branches" && rest === "main") {
      return Response.json({ commit: { sha: this.#head, commit: { tree: { sha: `tree-${this.#head}` } } } });
    }
    if (kind === "git/trees") {
      const tree = blobs.filter(({ commit }) => rest === `tree-${commit}`);
      return Response.json({ truncated: false, tree: tree.map(({ path: name, mode, sha, bytes }) => ({ path: name, mode, sha, size: bytes.byteLength })) });
    }
    const blob = blobs.find(({ sha }) => kind === "git/blobs" && rest === sha);
    return blob ? new Response(new Uint8Array(blob.bytes)) : new Response("{}", { status: 404 });
  }
}

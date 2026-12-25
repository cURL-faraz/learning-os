import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

interface Blob {
  mode: string;
  bytes: Buffer;
}
type Tree = ReadonlyMap<string, Blob>;
interface Commit {
  tree: string;
  parents: string[];
  message: string;
}
export type Files = Record<string, string | Uint8Array | { linkTo: string }>;
interface Sent {
  content?: string;
  base_tree?: string;
  tree?: { path: string; mode: string; sha: string }[];
  sha?: string;
  force?: boolean;
}
interface Answer {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
}

const gitHash = (kind: string, bytes: Uint8Array) => createHash("sha1").update(`${kind} ${bytes.byteLength}\0`).update(bytes).digest("hex");
const readBody = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

/** One repository, with the parts of git that the API shows. */
export class FakeRepository {
  readonly blobs = new Map<string, Buffer>();
  readonly trees = new Map<string, Tree>();
  readonly commits = new Map<string, Commit>();
  head = "";

  constructor(files: Files) {
    this.push(files);
  }

  addBlob(bytes: Buffer): string {
    const sha = gitHash("blob", bytes);
    this.blobs.set(sha, bytes);
    return sha;
  }
  addTree(tree: Tree): string {
    const sha = gitHash("tree", Buffer.from(JSON.stringify([...tree].map(([path, { mode, bytes }]) => [path, mode, gitHash("blob", bytes)]).sort())));
    this.trees.set(sha, tree);
    return sha;
  }
  addCommit(commit: Commit): string {
    const sha = randomBytes(20).toString("hex");
    this.commits.set(sha, commit);
    return sha;
  }

  /** Someone else takes files away. */
  remove(...paths: string[]): string {
    const tree = new Map([...this.tree].filter(([path]) => !paths.includes(path)));
    return (this.head = this.addCommit({ tree: this.addTree(tree), parents: [this.head], message: "Someone else" }));
  }
  /** What someone else pushes: files on top of the latest ones. */
  push(files: Files): string {
    const tree = new Map(this.tree);
    for (const [path, content] of Object.entries(files)) {
      const isLink = typeof content === "object" && "linkTo" in content;
      const bytes = Buffer.from(isLink ? content.linkTo : content);
      this.addBlob(bytes);
      tree.set(path, { mode: isLink ? "120000" : "100644", bytes });
    }
    this.head = this.addCommit({ tree: this.addTree(tree), parents: this.head ? [this.head] : [], message: "Someone else" });
    return this.head;
  }

  get tree(): Tree {
    return this.trees.get(this.commits.get(this.head)?.tree ?? "") ?? new Map<string, Blob>();
  }
  /** The files as they are now. */
  get files(): Record<string, string> {
    return Object.fromEntries([...this.tree].map(([path, { bytes }]) => [path, bytes.toString("utf8")]));
  }
  /** Messages, the latest first. */
  get history(): string[] {
    const messages: string[] = [];
    for (let commit = this.commits.get(this.head); commit; commit = this.commits.get(commit.parents[0] ?? "")) messages.push(commit.message);
    return messages;
  }
}

/** GitHub's API on this machine, over HTTP. Only the parts the app uses, and as strict as the real one. */
export class FakeGitHubApi {
  readonly token = "github_pat_fake_token_for_tests";
  readonly requests: string[] = [];
  /** Answers instead of the repository when it gives something. */
  before: ((request: string) => Answer | undefined) | undefined;
  readonly #server = createServer((request, response) => {
    void (async () => {
      const body = await readBody(request);
      const name = `${request.method ?? ""} ${request.url ?? ""}`;
      this.requests.push(name);
      const answer = this.before?.(name) ?? this.#answer(request, body);
      response.writeHead(answer.status ?? 200, { ...answer.headers });
      response.end(Buffer.isBuffer(answer.body) ? answer.body : JSON.stringify(answer.body ?? { message: "fake" }));
    })();
  });
  #address = "";

  constructor(readonly repositories: Record<string, FakeRepository>) {}

  async start(): Promise<void> {
    await new Promise<void>((resolve) => { this.#server.listen(0, "127.0.0.1", resolve); });
    this.#address = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }
  async stop(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise((resolve) => this.#server.close(resolve));
  }

  /** In place of the global `fetch`. Anything but GitHub's API is refused, so no test reaches the network. */
  fetchFrom(realFetch: typeof fetch): typeof fetch {
    return (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== "https://api.github.com") return Promise.reject(new Error("A test tried to reach the network."));
      return realFetch(`${this.#address}${url.pathname}${url.search}`, init);
    };
  }

  #answer(request: IncomingMessage, body: string): Answer {
    if (request.headers.authorization !== `Bearer ${this.token}`) return { status: 401 };
    const [, name = "", rest = ""] = /^\/repos\/([^/]+\/[^/]+)\/(.*)$/.exec(request.url ?? "") ?? [];
    const repository = this.repositories[name];
    if (!repository) return { status: 404 };
    const at = `${request.method ?? ""} ${rest}`;
    const sent = (body ? JSON.parse(body) : {}) as Sent;
    const { blobs, trees, commits } = repository;

    if (at === "GET branches/main") return { body: { commit: { sha: repository.head, commit: { tree: { sha: commits.get(repository.head)?.tree } } } } };
    const tree = trees.get(/^GET git\/trees\/(\w+)\?recursive=1$/.exec(at)?.[1] ?? "");
    if (tree) {
      const folders = new Set([...tree.keys()].flatMap((path) => path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"))));
      return {
        body: {
          truncated: false,
          tree: [
            ...[...folders].map((path) => ({ path, mode: "040000", type: "tree", sha: gitHash("tree", Buffer.from(path)) })),
            ...[...tree].map(([path, { mode, bytes }]) => ({ path, mode, type: "blob", sha: gitHash("blob", bytes), size: bytes.byteLength })),
          ],
        },
      };
    }
    const blob = blobs.get(/^GET git\/blobs\/(\w+)$/.exec(at)?.[1] ?? "");
    if (blob) return { body: blob };
    if (at === "POST git/blobs") return { status: 201, body: { sha: repository.addBlob(Buffer.from(sent.content ?? "")) } };
    if (at === "POST git/trees") {
      const base = trees.get(sent.base_tree ?? "");
      if (!base) return { status: 422 };
      const next = new Map(base);
      for (const { path, mode, sha } of sent.tree ?? []) {
        const bytes = blobs.get(sha);
        if (!bytes) return { status: 422 };
        next.set(path, { mode, bytes });
      }
      return { status: 201, body: { sha: repository.addTree(next) } };
    }
    if (at === "POST git/commits") return { status: 201, body: { sha: repository.addCommit(sent as unknown as Commit) } };
    if (at === "PATCH git/refs/heads%2Fmain" || at === "PATCH git/refs/heads/main") {
      const sha = sent.sha ?? "";
      // Only a fast-forward, and never by force.
      if (sent.force !== false || !commits.get(sha)?.parents.includes(repository.head)) return { status: 422, body: { message: "Update is not a fast forward" } };
      repository.head = sha;
      return { body: {} };
    }
    return { status: 404 };
  }
}

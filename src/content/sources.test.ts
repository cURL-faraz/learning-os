import { beforeEach, describe, expect, test, vi } from "vitest";
import { FakeGitHub, writeVault, type VaultFiles } from "../../tests/support/vault";
import { ContentSourceError, folderSource, githubSource, type ContentSource } from "./index";

const files = {
  "Roadmaps/a.yaml": "id: a\n",
  "Lessons/b/lesson.md": "\uFEFFسلام  two  spaces \r\n",
  "Boards/c.board.yaml": "id: c\n",
  "Boards/c.light.svg": "<svg/>",
  "Boards/c.dark.svg": "<svg/>",
};

let github: FakeGitHub;
beforeEach(() => {
  github = new FakeGitHub({});
  vi.stubGlobal("fetch", github.fetch);
});
const openGitHub = (token = FakeGitHub.token, branch = "main") =>
  githubSource({ repository: "someone/vault", branch, token });

const kinds: Record<string, (content: VaultFiles) => Promise<ContentSource>> = {
  folder: async (content) => folderSource(await writeVault(content)),
  GitHub: (content) => {
    github.push(content);
    return Promise.resolve(openGitHub());
  },
};

async function failureOf(source: ContentSource): Promise<string> {
  const error = await source.read().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ContentSourceError);
  return String(error);
}

describe.each(Object.entries(kinds))("content source contract: %s", (_, open) => {
  test("gives every content file with its exact text, and nothing else", async () => {
    const source = await open({
      ...files,
      "README.md": "x",
      "Notes/Mine/private.md": "x",
      "Lessons/b/draft.md": "x",
      "Lessons/deep/er/lesson.md": "x",
      "Boards/c.excalidraw": "{}",
    });
    expect(Object.fromEntries((await source.read()).files)).toEqual(files);
  });

  test("the version changes when a file changes, and only then", async () => {
    const source = await open(files);
    const { version } = await source.read();
    expect((await source.read()).version).toBe(version);
    const changed = await open({ ...files, "Roadmaps/a.yaml": "id: b\n" });
    expect((await changed.read()).version).not.toBe(version);
  });

  test("links are never followed", async () => {
    const outside = await writeVault({ "lesson.md": "secret", "x.yaml": "secret" });
    const source = await open({
      ...files,
      "Roadmaps/x.yaml": { linkTo: `${outside}/x.yaml` },
      "Lessons/x": { linkTo: outside },
    });
    expect(Object.fromEntries((await source.read()).files)).toEqual(files);
  });

  test("a vault without content is an error, not empty content", async () => {
    expect(await failureOf(await open({ "README.md": "x" }))).toContain("no roadmaps, lessons or boards");
  });

  test("a file that is too large or not text is named, and the others are read", async () => {
    const source = await open({
      ...files,
      "Roadmaps/bad.yaml": new Uint8Array([0xff, 0xfe, 0x00]),
      "Lessons/big/lesson.md": "x".repeat(256 * 1024 + 1),
      "Boards/big.light.svg": "x".repeat(1536 * 1024 + 1),
    });
    const snapshot = await source.read();
    expect(Object.fromEntries(snapshot.files)).toEqual(files);
    expect(Object.fromEntries(snapshot.unreadable)).toEqual({
      "Roadmaps/bad.yaml": "not text",
      "Lessons/big/lesson.md": "too large",
      "Boards/big.light.svg": "too large",
    });
    if (github.requests.length) expect(github.requests.filter((path) => path.includes("/blobs/"))).toHaveLength(6);
  });

  test("files that look like content but have the wrong name are listed", async () => {
    const source = await open({ ...files, "Roadmaps/a.yml": "x", "lessons2/b.md": "x", "Boards/.x.md": "x", "Boards/c.png": "x" });
    expect((await source.read()).ignored).toEqual(["Roadmaps/a.yml"]);
  });

  test("a vault that is too large as a whole is an error", async () => {
    const board = "x".repeat(1_500_000);
    const boards = Object.fromEntries(Array.from({ length: 22 }, (_, index) => [`Boards/${index}.light.svg`, board]));
    expect(await failureOf(await open(boards))).toContain("more than 30 MB");
    expect(github.requests.filter((path) => path.includes("/blobs/"))).toEqual([]);
  });
});

test("a missing folder is a clear error", async () => {
  expect(await failureOf(folderSource("/no/such/vault"))).toContain("/no/such/vault does not exist");
});

describe("GitHub", () => {
  test("downloads only what changed since the last snapshot", async () => {
    github.push(files);
    const source = openGitHub();
    const first = await source.read();
    github.requests.length = 0;
    github.push({ ...files, "Roadmaps/a.yaml": "id: changed\n" });
    const second = await source.read(first);
    expect(second.files.get("Roadmaps/a.yaml")).toBe("id: changed\n");
    expect(github.requests.filter((path) => path.includes("/blobs/"))).toHaveLength(1);
  });

  test("a push while reading does not mix two commits", async () => {
    const old = github.push(files);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await github.fetch(url, init);
      if (url.includes("/branches/")) github.push({ "Roadmaps/a.yaml": "new", "Lessons/b/lesson.md": "new" });
      return response;
    });
    const snapshot = await openGitHub().read();
    expect(snapshot.version).toBe(old);
    expect(Object.fromEntries(snapshot.files)).toEqual(files);
  });

  test.each([
    ["an expired token", () => openGitHub("github_pat_old"), undefined, "token is wrong or has expired"],
    ["a missing branch", () => openGitHub(undefined, "gone"), undefined, "does not exist or the read token has no access"],
    ["one file failing", openGitHub, { match: "/blobs/", respond: () => new Response("", { status: 500 }) }, "status 500"],
    [
      "the rate limit",
      openGitHub,
      { match: "", respond: () => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }) },
      "request limit",
    ],
    ["an odd answer", openGitHub, { match: "/branches/", respond: () => new Response("<html>") }, "unexpected answer"],
    [
      "a cut-off file list",
      openGitHub,
      { match: "/trees/", respond: () => Response.json({ truncated: true, tree: [] }) },
      "too many files",
    ],
    [
      "a network error that quotes the token",
      openGitHub,
      {
        match: "",
        respond: () => {
          throw new TypeError(`bad header Bearer ${FakeGitHub.token}`);
        },
      },
      "could not be reached",
    ],
  ])("%s is a clear error without the token", async (_, open, failure, message) => {
    github.push(files);
    github.failure = failure;
    const error = await failureOf(open());
    expect(error).toContain(message);
    expect(error).not.toContain("github_pat");
  });
});

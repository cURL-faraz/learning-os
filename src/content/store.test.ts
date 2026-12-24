import { createHmac } from "node:crypto";
import { inspect } from "node:util";
import { beforeEach, describe, expect, test, vi, type MockInstance } from "vitest";
import { stubEnv } from "../../tests/support/env";
import { FakeGitHub, writeVault, type VaultFiles } from "../../tests/support/vault";

const secret = "s".repeat(32);
const roadmap = (title: string): VaultFiles => ({ "Roadmaps/r.yaml": `id: r\ntitle: ${title}\nlayers: [{ id: l, title: L, nodes: [] }]` });
const svg = '<svg viewBox="0 0 1 1"><g data-stage="1"><text>a &lt; b</text></g></svg>';

let github: FakeGitHub;
let log: MockInstance<typeof console.error>;

/** Loads the app as a new server instance would; the database is shared unless emptied. */
async function newInstance(env: Record<string, string>) {
  vi.resetModules();
  delete (globalThis as { learningOsVault?: unknown }).learningOsVault;
  stubEnv(env);
  return import("./index");
}
const onGitHub = () =>
  newInstance({
    VAULT_FOLDER: "",
    VAULT_REPOSITORY: "someone/vault",
    VAULT_READ_TOKEN: FakeGitHub.token,
    VAULT_WEBHOOK_SECRET: secret,
  });

beforeEach(async () => {
  github = new FakeGitHub(roadmap("First"));
  vi.stubGlobal("fetch", github.fetch);
  log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  stubEnv();
  const { getDb, vaultSnapshot } = await import("@/db");
  await (await getDb()).delete(vaultSnapshot);
});

const titles = async (app: Awaited<ReturnType<typeof newInstance>>) =>
  (await app.getRoadmaps()).map(({ title }) => title);
const statusOf = async (app: Awaited<ReturnType<typeof newInstance>>) => {
  const status = await app.getContentStatus();
  if (!status) throw new Error("no vault");
  return status;
};
const down = { match: "", respond: () => new Response("", { status: 500 }) };

describe("reading", () => {
  test("lessons, roadmaps and boards come by id; an unknown id is undefined", async () => {
    const app = await newInstance({ VAULT_FOLDER: "fixtures/vault" });
    expect(await titles(app)).toEqual(["Practice path"]);
    expect((await app.getRoadmap("practice-path"))?.layers).toHaveLength(2);
    expect((await app.getLesson("how-queues-work"))?.steps).toHaveLength(5);
    const board = await app.getBoard("queue-flow");
    expect(board?.description).toContain("id: queue-flow");
    expect(board?.dark).toContain('<g data-stage="2"');
    for (const get of [app.getRoadmap, app.getLesson, app.getBoard]) {
      expect(await get("nothing")).toBeUndefined();
      expect(await get("../../etc/passwd")).toBeUndefined();
    }
  });

  test("a broken file throws its problems and leaves the others readable", async () => {
    const files = { ...roadmap("Good"), "Roadmaps/bad.yaml": "id: bad", "Lessons/x/lesson.md": "oops" };
    const app = await newInstance({ VAULT_FOLDER: await writeVault(files) });
    await expect(app.getLesson("x")).rejects.toThrow(app.ContentError);
    await expect(app.getRoadmap("bad")).rejects.toMatchObject({
      problems: expect.arrayContaining([expect.objectContaining({ message: '"title" is missing.' })]) as unknown,
    });
    expect(await titles(app)).toEqual(["Good"]);
    expect((await statusOf(app)).problems.length).toBeGreaterThan(2);
  });

  test("a content error can be logged: it holds no text from the vault", async () => {
    const app = await newInstance({ VAULT_FOLDER: await writeVault({ "Roadmaps/bad.yaml": "id: bad\nhidden_word: 1" }) });
    const error = await app.getRoadmap("bad").catch((caught: unknown) => caught);
    expect(error).toMatchObject({ message: "Roadmaps/bad.yaml has 3 problems." });
    expect(inspect(error, { showHidden: true })).not.toContain("hidden_word");
    expect(JSON.stringify(error)).not.toContain("hidden_word");
  });

  test("only broken roadmaps is an error, not an empty list", async () => {
    const app = await newInstance({ VAULT_FOLDER: await writeVault({ "Roadmaps/bad.yaml": "id: bad" }) });
    await expect(app.getRoadmaps()).rejects.toThrow(app.ContentError);
  });

  test("a board's SVG is rewritten from its allowed parts", async () => {
    const files = { "Boards/b.board.yaml": "id: b", "Boards/b.light.svg": `<?xml version="1.0"?>\n<!-- x -->${svg}`, "Boards/b.dark.svg": svg };
    const app = await newInstance({ VAULT_FOLDER: await writeVault(files) });
    expect((await app.getBoard("b"))?.light).toBe(svg);
  });

  test("ids in a board belong to that board and theme, and so do the references to them", async () => {
    const drawing =
      '<svg aria-labelledby="t d"><title id="t">T</title><marker id="m"></marker><path id="__next_f" marker-end="url(#m)" data-of="t"></path></svg>';
    const files = { "Boards/b.board.yaml": "id: b", "Boards/b.light.svg": drawing, "Boards/b.dark.svg": drawing };
    const app = await newInstance({ VAULT_FOLDER: await writeVault(files) });
    const read = await app.getBoard("b");
    expect(read?.light).toBe(
      '<svg aria-labelledby="b--light--t b--light--d"><title id="b--light--t">T</title><marker id="b--light--m"></marker><path id="b--light--__next_f" marker-end="url(#b--light--m)" data-of="t"></path></svg>',
    );
    expect(read?.dark).toBe(read?.light.replaceAll("--light--", "--dark--"));
  });
});

test("without a vault there is no content, no status and no webhook, and nothing fails", async () => {
  const app = await newInstance({ VAULT_FOLDER: "" });
  expect(await app.getRoadmaps()).toEqual([]);
  expect(await app.getRoadmap("r")).toBeUndefined();
  expect(await app.getLesson("x")).toBeUndefined();
  expect(await app.getBoard("b")).toBeUndefined();
  expect(await app.getContentStatus()).toBeNull();
  expect(await app.refreshContent()).toBeNull();
  const push = new Request("http://localhost:3000/api/content/webhook", { method: "POST", body: "{}" });
  expect((await app.receivePush(push)).status).toBe(404);
});

describe("refreshing", () => {
  test("a folder is read at the start, and again on a manual refresh", async () => {
    const folder = await writeVault(roadmap("First"));
    const app = await newInstance({ VAULT_FOLDER: folder });
    expect(await titles(app)).toEqual(["First"]);
    await writeVault(roadmap("Second"), folder);
    expect(await titles(app)).toEqual(["First"]);
    await app.refreshContent();
    expect(await titles(app)).toEqual(["Second"]);
    await writeVault(roadmap("Third"), folder);
    expect(await titles(await newInstance({ VAULT_FOLDER: folder }))).toEqual(["Third"]);
  });

  test("GitHub is asked once, and every instance sees a refresh made by another", async () => {
    const one = await onGitHub();
    expect(await titles(one)).toEqual(["First"]);
    const { length } = github.requests;
    const two = await onGitHub();
    expect(await titles(two)).toEqual(["First"]);
    expect(github.requests).toHaveLength(length);

    github.push(roadmap("Second"));
    await two.refreshContent();
    // The first instance still has the old version in memory, and notices.
    expect(await titles(one)).toEqual(["Second"]);
  });

  test("a failed refresh keeps the last good content and says why, until one succeeds", async () => {
    const app = await onGitHub();
    const before = await statusOf(app);
    expect(before.failure).toBeNull();
    github.push(roadmap("Second"));
    github.failure = down;
    const failed = await app.refreshContent();
    expect(failed).toMatchObject({ version: before.version, refreshedAt: before.refreshedAt });
    expect(failed?.failure).toContain("status 500");

    const restarted = await onGitHub();
    expect(await titles(restarted)).toEqual(["First"]);
    expect((await statusOf(restarted)).failure).toContain("status 500");
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain(FakeGitHub.token);

    github.failure = undefined;
    expect((await restarted.refreshContent())?.failure).toBeNull();
    expect(await titles(restarted)).toEqual(["Second"]);
  });

  test("a vault that was never read is an error, not empty content", async () => {
    github.failure = down;
    const app = await onGitHub();
    await expect(app.getRoadmaps()).rejects.toThrow(app.ContentSourceError);
    github.failure = undefined;
    expect(await titles(app)).toEqual(["First"]);
  });

  test("a refresh that fails does not undo one that began earlier and finishes later", async () => {
    const app = await onGitHub();
    await app.getRoadmaps();
    github.push(roadmap("Second"));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await github.fetch(url, init);
      if (!held && url.includes("/blobs/")) {
        held = true;
        await gate;
      }
      return response;
    });
    const slow = app.refreshContent();
    await vi.waitUntil(() => held);
    await new Promise((resolve) => setTimeout(resolve, 5));
    github.failure = down;
    expect((await app.refreshContent())?.failure).toContain("status 500");
    release();
    await slow;
    expect(await titles(app)).toEqual(["Second"]);
    // The newest attempt did fail, and stays visible until the next good one.
    expect((await statusOf(app)).failure).toContain("status 500");
    github.failure = undefined;
    expect((await app.refreshContent())?.failure).toBeNull();
  });

  test("a hostile file reaches no other file, in memory or in the database", async () => {
    const app = await onGitHub();
    await app.getRoadmaps();
    const hostile = `<svg>${"&".repeat(300_000)}</svg>`;
    github.push({ ...roadmap("Second"), "Boards/b.light.svg": hostile, "Roadmaps/odd.yaml": new Uint8Array([0xff]) });
    expect((await app.refreshContent())?.failure).toBeNull();
    for (const open of [() => Promise.resolve(app), onGitHub]) {
      const instance = await open();
      expect(await titles(instance)).toEqual(["Second"]);
      await expect(instance.getBoard("b")).rejects.toThrow(instance.ContentError);
      await expect(instance.getRoadmap("odd")).rejects.toThrow(instance.ContentError);
    }
  });

  test("a stored snapshot that this version cannot use is read again from the source", async () => {
    await (await onGitHub()).getRoadmaps();
    const { getDb, vaultSnapshot } = await import("@/db");
    for (const files of ['[["Roadmaps/r.yaml","old shape"]]', "not JSON"]) {
      await (await getDb()).update(vaultSnapshot).set({ files });
      expect(await titles(await onGitHub())).toEqual(["First"]);
    }
  });

  test("a slow old refresh does not overwrite a newer one", async () => {
    const app = await onGitHub();
    await app.getRoadmaps();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let held = false;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await github.fetch(url, init);
      if (!held && url.includes("/branches/")) {
        held = true;
        await gate;
      }
      return response;
    });
    const slow = app.refreshContent();
    await vi.waitUntil(() => held);
    github.push(roadmap("Second"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await app.refreshContent();
    release();
    await slow;
    expect(await titles(app)).toEqual(["Second"]);
  });
});

describe("the push webhook", () => {
  const sign = (body: string, key = secret) => `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;
  function push(options: { body?: string; signature?: string | null; event?: string } = {}) {
    const { body = JSON.stringify({ ref: "refs/heads/main" }), event = "push" } = options;
    const signature = options.signature === undefined ? sign(body) : options.signature;
    return new Request("http://localhost:3000/api/content/webhook", {
      method: "POST",
      body,
      headers: { "x-github-event": event, ...(signature === null ? {} : { "x-hub-signature-256": signature }) },
    });
  }
  async function start() {
    const app = await onGitHub();
    await app.getRoadmaps();
    github.push(roadmap("Second"));
    return app;
  }

  test("a signed push to the branch refreshes the content", async () => {
    const app = await start();
    const response = await app.receivePush(push({ body: JSON.stringify({ ref: "refs/heads/main", note: "é" }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ refreshed: true, problems: 0 });
    expect(await titles(app)).toEqual(["Second"]);
  });

  test("a large push is read", async () => {
    const app = await start();
    const body = JSON.stringify({ ref: "refs/heads/main", commits: ["x".repeat(3_900_000)] });
    expect((await app.receivePush(push({ body }))).status).toBe(200);
    expect(await titles(app)).toEqual(["Second"]);
  });

  test("when GitHub still answers with the commit before, it is asked once more", async () => {
    const app = await start();
    const after = github.push(roadmap("Third"));
    const body = JSON.stringify({ ref: "refs/heads/main", after });
    let stale = 1;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url.includes("/branches/") && stale-- > 0) {
        return Response.json({ commit: { sha: "old", commit: { tree: { sha: `tree-${after}` } } } });
      }
      return github.fetch(url, init);
    });
    expect(await (await app.receivePush(push({ body }))).json()).toMatchObject({ refreshed: true, version: after });
    const { length } = github.requests;
    await app.receivePush(push({ body }));
    expect(github.requests.slice(length).filter((path) => path.includes("/branches/"))).toHaveLength(1);
    await app.receivePush(push({ body: JSON.stringify({ ref: "refs/heads/main", after: "never" }) }));
    expect(github.requests.slice(length).filter((path) => path.includes("/branches/"))).toHaveLength(3);
  });

  test.each([
    ["no signature", { signature: null }, 401],
    ["another secret", { signature: sign('{"ref":"refs/heads/main"}', "x".repeat(32)) }, 401],
    ["a changed body", { signature: sign("{}") }, 401],
    ["a non-ASCII signature of the same length", { signature: "é".repeat(71) }, 401],
    ["another branch", { body: '{"ref":"refs/heads/draft"}' }, 200],
    ["a tag named like the branch", { body: '{"ref":"refs/tags/main"}' }, 200],
    ["another event", { event: "ping" }, 200],
    ["no JSON", { body: "ref=main" }, 400],
    ["a huge body", { body: "x".repeat(4_000_001) }, 413],
  ])("%s changes nothing", async (_, options, status) => {
    const app = await start();
    const { length } = github.requests;
    expect((await app.receivePush(push(options))).status).toBe(status);
    expect(github.requests).toHaveLength(length);
  });

  test("a failed refresh is visible in GitHub's delivery list", async () => {
    const app = await start();
    github.failure = down;
    const response = await app.receivePush(push());
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(FakeGitHub.token);
  });

  test("there is no webhook for a folder", async () => {
    const app = await newInstance({});
    expect((await app.receivePush(push())).status).toBe(404);
  });
});

describe("what the learner wrote in Notes/Mine", () => {
  test("comes with its path, is no lesson content, and leaves with its file", async () => {
    const mine = { "Notes/Mine/a.md": "A", "Notes/Mine/Week 1/یادداشت.md": "B" };
    const others = { "Notes/Mine/.trash/c.md": "C", "Notes/Mine/d.png": "D", "Notes/Auto/e.md": "E", "Notes/f.md": "F" };
    github.push({ ...roadmap("First"), ...mine, ...others });
    const app = await onGitHub();
    expect(Object.fromEntries((await app.getVaultNotes()).notes)).toEqual(mine);
    expect((await statusOf(app)).problems).toEqual([]);
    github.push({ ...roadmap("First"), "Notes/Mine/a.md": "A2" });
    await app.refreshContent();
    expect([...(await app.getVaultNotes()).notes]).toEqual([["Notes/Mine/a.md", "A2"]]);
    // Another instance has them from the database.
    expect([...(await (await onGitHub()).getVaultNotes()).notes]).toEqual([["Notes/Mine/a.md", "A2"]]);
  });

  test("too much of it never keeps lessons from being read", async () => {
    const large = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`Notes/Mine/${index}.md`, "x".repeat(200_000)]));
    const app = await newInstance({ VAULT_FOLDER: await writeVault({ ...roadmap("Good"), ...large, "Notes/Mine/huge.md": "x".repeat(300_000), "Notes/Mine/binary.md": new Uint8Array([0xff]) }) });
    expect(await titles(app)).toEqual(["Good"]);
    const { notes, unread } = await app.getVaultNotes();
    expect(notes.size + unread.length).toBe(32);
    expect(unread).toEqual(expect.arrayContaining(["Notes/Mine/binary.md", "Notes/Mine/huge.md"]));
  });
});

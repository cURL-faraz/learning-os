import { createHmac } from "node:crypto";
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
    await expect(app.getRoadmap("bad")).rejects.toThrow('Roadmaps/bad.yaml:1 "title" is missing.');
    expect(await titles(app)).toEqual(["Good"]);
    expect((await statusOf(app)).problems.length).toBeGreaterThan(2);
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

  test.each([
    ["no signature", { signature: null }, 401],
    ["another secret", { signature: sign('{"ref":"refs/heads/main"}', "x".repeat(32)) }, 401],
    ["a changed body", { signature: sign("{}") }, 401],
    ["a non-ASCII signature of the same length", { signature: "é".repeat(71) }, 401],
    ["another branch", { body: '{"ref":"refs/heads/draft"}' }, 200],
    ["a tag named like the branch", { body: '{"ref":"refs/tags/main"}' }, 200],
    ["another event", { event: "ping" }, 200],
    ["no JSON", { body: "ref=main" }, 400],
    ["a huge body", { body: "x".repeat(1_000_001) }, 413],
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

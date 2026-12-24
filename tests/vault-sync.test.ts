import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

// Everything happens in a temporary folder that is also the home folder, with a fake `launchctl` in
// front of the real one. "GitHub" is a bare repository beside it.

const script = path.resolve("scripts/vault-sync");
const notice = "Vault sync stopped.md";
let root = "";
let vault = "";
let other = "";
const environment = (): NodeJS.ProcessEnv => ({
  NODE_ENV: "test",
  PATH: `${root}/bin:${process.env["PATH"] ?? ""}`, HOME: root, VAULT_SYNC_QUIET_SECONDS: "0",
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: `${root}/gitconfig`,
});
const git = (folder: string, ...command: string[]) => execFileSync("git", ["-C", folder, ...command], { env: environment(), encoding: "utf8", stdio: "pipe" }).trim();
const run = (command: string[], extra: Record<string, string> = {}) => {
  const { status, stdout, stderr } = spawnSync(script, command, { env: { ...environment(), ...extra }, encoding: "utf8" });
  return { status, output: stdout + stderr };
};
const once = (extra?: Record<string, string>) => run(["once", vault], extra);
const write = (folder: string, name: string, text: string) => {
  mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  writeFileSync(path.join(folder, name), text);
};
const read = (folder: string, name: string) => readFileSync(path.join(folder, name), "utf8");
const has = (folder: string, name: string) => existsSync(path.join(folder, name));
/** Someone else, such as the app. */
const pushFromOutside = (name: string, text: string) => {
  git(other, "pull", "--quiet");
  write(other, name, text);
  git(other, "add", "--all");
  git(other, "commit", "--quiet", "-m", "Outside");
  git(other, "push", "--quiet");
};
const onGitHub = (name: string) => git(`${root}/github.git`, "show", `main:${name}`);

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "vault-sync-")));
  vault = path.join(root, "My vault & more");
  other = path.join(root, "other");
  mkdirSync(`${root}/bin`);
  writeFileSync(`${root}/bin/launchctl`, `#!/bin/sh\necho "$@" >>"${root}/launchctl.log"\n`);
  chmodSync(`${root}/bin/launchctl`, 0o755);
  writeFileSync(`${root}/gitconfig`, "[user]\nname = Test\nemail = test@example.test\n[init]\ndefaultBranch = main\n");
  git(root, "init", "--quiet", "--bare", "github.git");
  git(root, "clone", "--quiet", "github.git", vault);
  write(vault, "Roadmaps/r.yaml", "id: r\n");
  write(vault, "Notes/Mine/a.md", "one\ntwo\nthree\n");
  git(vault, "add", "--all");
  git(vault, "commit", "--quiet", "-m", "First");
  git(vault, "push", "--quiet", "-u", "origin", "main");
  git(root, "clone", "--quiet", "github.git", other);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

test("changes travel both ways, with odd names, new and removed files", () => {
  write(vault, "Notes/Mine/یادداشت \"q\".md", "سلام");
  rmSync(path.join(vault, "Notes/Mine/a.md"));
  pushFromOutside("Notes/Auto/x.md", "from the app");
  expect(once().status).toBe(0);
  expect(read(vault, "Notes/Auto/x.md")).toBe("from the app");
  git(other, "pull", "--quiet");
  expect(read(other, "Notes/Mine/یادداشت \"q\".md")).toBe("سلام");
  expect(has(other, "Notes/Mine/a.md")).toBe(false);
  expect(git(vault, "status", "--porcelain")).toBe("");
});

test("nothing new makes no commit", () => {
  const before = git(vault, "rev-parse", "HEAD");
  expect(once()).toEqual({ status: 0, output: "" });
  expect(git(vault, "rev-parse", "HEAD")).toBe(before);
});

test("both sides changed other lines of one file: both are kept", () => {
  write(vault, "Notes/Mine/a.md", "one\ntwo\nthree\n\n\n\nfrom the Mac\n");
  pushFromOutside("Notes/Mine/a.md", "from outside\none\ntwo\nthree\n");
  expect(once().status).toBe(0);
  expect(onGitHub("Notes/Mine/a.md")).toBe("from outside\none\ntwo\nthree\n\n\n\nfrom the Mac");
});

test("a conflict stops, changes no text on either side, says so in a file, and goes on once it is solved", () => {
  write(vault, "Notes/Mine/a.md", "one\nMac\nthree\n");
  pushFromOutside("Notes/Mine/a.md", "one\noutside\nthree\n");
  for (let times = 0; times < 2; times++) {
    expect(once().status).toBe(1);
    expect(read(vault, "Notes/Mine/a.md")).toBe("one\nMac\nthree\n");
    expect(onGitHub("Notes/Mine/a.md")).toBe("one\noutside\nthree");
    expect(read(vault, notice)).toContain("- Notes/Mine/a.md");
  }
  expect(has(vault, ".git/MERGE_HEAD")).toBe(false);
  // The learner is in the middle of solving it: signs of a conflict are never sent.
  expect(() => git(vault, "pull", "--no-rebase")).toThrow();
  expect(once().status).toBe(1);
  expect(read(vault, notice)).toContain("still open");
  expect(onGitHub("Notes/Mine/a.md")).toBe("one\noutside\nthree");
  write(vault, "Notes/Mine/a.md", "one\nMac and outside\nthree\n");
  git(vault, "add", "-A");
  git(vault, "commit", "--no-edit");
  expect(once().status).toBe(0);
  expect(onGitHub("Notes/Mine/a.md")).toBe("one\nMac and outside\nthree");
  expect(has(vault, notice)).toBe(false);
  expect(git(vault, "log", "--all", "--format=%H", "--", notice)).toBe("");
});

test("a file of the learner with the name of the notice is never touched", () => {
  write(vault, notice, "my own words\n");
  write(vault, "Notes/Mine/a.md", "one\nMac\nthree\n");
  pushFromOutside("Notes/Mine/a.md", "one\noutside\nthree\n");
  expect(once().status).toBe(1);
  expect(read(vault, notice)).toBe("my own words\n");
});

test("someone pushes while it pushes: it takes that over and tries again", () => {
  write(vault, "Notes/Mine/b.md", "b");
  // Git runs this just before it sends.
  write(vault, ".git/hooks/pre-push", `#!/bin/sh\n[ -e "${root}/done" ] && exit 0\ntouch "${root}/done"\nunset GIT_DIR\ncd "${other}" && echo x > raced.md && git add -A && git commit -qm race && git push -q\n`);
  chmodSync(path.join(vault, ".git/hooks/pre-push"), 0o755);
  expect(once().status).toBe(0);
  expect([onGitHub("raced.md"), onGitHub("Notes/Mine/b.md")]).toEqual(["x", "b"]);
});

test("a file that is being written is left for the next time", () => {
  write(vault, "Notes/Mine/b.md", "half");
  expect(once({ VAULT_SYNC_QUIET_SECONDS: "60" }).output).toContain("being written");
  expect(git(vault, "status", "--porcelain")).toContain("b.md");
});

test("no connection is no reason to stop; a login that fails is, and shows no secret", () => {
  git(vault, "remote", "set-url", "origin", "http://name:hidden-secret@127.0.0.1:9/x.git");
  write(vault, "Notes/Mine/b.md", "b");
  expect(once().status).toBe(0);
  expect(has(vault, notice)).toBe(false);
  git(vault, "remote", "set-url", "origin", `${root}/nothing.git`);
  expect(once().status).toBe(1);
  expect(read(vault, notice)).toContain("did not accept the login");
  write(root, "bin/git-remote-odd", "#!/bin/sh\necho 'fatal: no access to https://name:hidden-secret@host/x.git' >&2\nexit 128\n");
  chmodSync(`${root}/bin/git-remote-odd`, 0o755);
  git(vault, "remote", "set-url", "origin", "odd://x");
  const { output } = once();
  expect(output + read(vault, notice)).not.toContain("hidden-secret");
});

test("a history that is not the same is never forced together", () => {
  git(other, "checkout", "--quiet", "--orphan", "new");
  git(other, "commit", "--quiet", "-m", "Another beginning");
  git(other, "push", "--quiet", "--force", "origin", "new:main");
  const theirs = git(`${root}/github.git`, "rev-parse", "main");
  const mine = git(vault, "rev-parse", "HEAD");
  expect(once().status).toBe(1);
  expect([git(`${root}/github.git`, "rev-parse", "main"), git(vault, "rev-parse", "HEAD")]).toEqual([theirs, mine]);
  expect(has(vault, notice)).toBe(true);
});

test("a second one waits for its turn, and one that was cut off does not block", () => {
  write(vault, "Notes/Mine/b.md", "b");
  write(vault, ".git/learning-os-sync.lock/pid", String(process.pid));
  expect(once().output).toContain("Another sync is running");
  write(vault, ".git/learning-os-sync.lock/pid", "99999999");
  expect(once().status).toBe(0);
  expect(onGitHub("Notes/Mine/b.md")).toBe("b");
  expect(has(vault, ".git/learning-os-sync.lock")).toBe(false);
});

test("a folder that is not the vault is refused and stays as it was", () => {
  const wrong = path.join(root, "wrong");
  git(root, "clone", "--quiet", "github.git", wrong);
  rmSync(path.join(wrong, "Roadmaps"), { recursive: true });
  for (const folder of [wrong, path.join(vault, "Notes"), root, `${root}/nothing`]) expect(run(["once", folder]).status).toBe(1);
  expect(has(wrong, notice)).toBe(false);
  expect(run(["once"]).status).toBe(1);
});

test.runIf(process.platform === "darwin")("install describes the job and starts it; uninstall takes both away", () => {
  const plist = `${root}/Library/LaunchAgents/learning-os.vault-sync.plist`;
  const copy = `${root}/Library/Application Support/Learning OS/vault-sync`;
  expect(run(["install", vault]).status).toBe(0);
  const job = JSON.parse(execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist], { encoding: "utf8" })) as Record<string, unknown>;
  expect(job).toMatchObject({ Label: "learning-os.vault-sync", ProgramArguments: ["/bin/bash", copy, "once", vault], StartInterval: 120, RunAtLoad: true });
  expect(Object.keys(job["EnvironmentVariables"] as object)).toEqual(["PATH"]);
  write(vault, "Notes/Mine/b.md", "b");
  expect(spawnSync("/bin/bash", [copy, "once", vault], { env: environment() }).status).toBe(0);
  expect(onGitHub("Notes/Mine/b.md")).toBe("b");
  expect(run(["uninstall"]).status).toBe(0);
  expect([existsSync(plist), existsSync(copy)]).toEqual([false, false]);
  expect(readFileSync(`${root}/launchctl.log`, "utf8")).toMatch(/^bootout gui\/\d+\/learning-os\.vault-sync\nbootstrap gui\/\d+ .*\nbootout /);
});

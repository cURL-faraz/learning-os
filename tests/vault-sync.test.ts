import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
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
  write(root, "bin/vault-sync", "#!/bin/bash\nsleep 60 & wait\n");
  chmodSync(`${root}/bin/vault-sync`, 0o755);
  const running = spawn(`${root}/bin/vault-sync`, { env: environment(), detached: true });
  write(vault, ".git/learning-os-sync.lock/pid", String(running.pid));
  expect(once().output).toContain("Another sync is running");
  if (running.pid) process.kill(-running.pid);
  // Its number belongs to another program by now.
  write(vault, ".git/learning-os-sync.lock/pid", String(process.pid));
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

test("a file that git ignores is never replaced by one from GitHub", () => {
  write(vault, ".gitignore", "Private/\nHidden\nPlain\n");
  once();
  write(vault, "Private/x.md", "only here");
  write(vault, "Hidden", "a file where a folder comes");
  write(vault, "Plain/deep/y.md", "a folder where a file comes");
  git(other, "pull", "--quiet");
  for (const name of ["Private/x.md", "Hidden/z.md", "Plain"]) write(other, name, "outside");
  git(other, "add", "--force", "--all");
  git(other, "commit", "--quiet", "-m", "Forced");
  git(other, "push", "--quiet");
  expect(once().status).toBe(1);
  expect([read(vault, "Private/x.md"), read(vault, "Hidden"), read(vault, "Plain/deep/y.md")]).toEqual(["only here", "a file where a folder comes", "a folder where a file comes"]);
  for (const name of ["Private/x.md", "Hidden", "Plain/deep/y.md"]) expect(read(vault, notice)).toContain(`- ${name}\n`);
  for (const name of ["Private", "Hidden", "Plain"]) rmSync(path.join(vault, name), { recursive: true });
  expect(once().status).toBe(0);
  expect([read(vault, "Private/x.md"), has(vault, notice)]).toEqual(["outside", false]);
});

test.runIf(process.platform === "darwin")("an ignored file in other capitals is not replaced either", () => {
  write(vault, ".gitignore", "private/\n");
  once();
  write(vault, "private/x.md", "only here");
  git(other, "pull", "--quiet");
  git(other, "config", "core.ignorecase", "false");
  write(other, "Private/X.md", "outside");
  git(other, "add", "--force", "--all");
  git(other, "commit", "--quiet", "-m", "Forced");
  git(other, "push", "--quiet");
  expect(once().status).toBe(1);
  expect(read(vault, "private/x.md")).toBe("only here");
});

test("two names that are one on a Mac stop it before one text replaces the other", () => {
  write(vault, "Notes/b.md", "mine");
  // Straight into the repository, because a Mac cannot hold both.
  const blob = execFileSync("git", ["-C", other, "hash-object", "-w", "--stdin"], { env: environment(), input: "theirs", encoding: "utf8" }).trim();
  git(other, "update-index", "--add", "--cacheinfo", `100644,${blob},Notes/B.md`);
  git(other, "commit", "--quiet", "-m", "Capitals");
  git(other, "push", "--quiet");
  for (let times = 0; times < 2; times++) {
    expect(once().status).toBe(1);
    expect(read(vault, notice)).toMatch(/- Notes\/B\.md\n- Notes\/b\.md/);
    expect([read(vault, "Notes/b.md"), onGitHub("Notes/B.md")]).toEqual(["mine", "theirs"]);
  }
  rmSync(path.join(vault, "Notes/b.md"));
  write(vault, "Notes/c.md", "mine");
  expect(once().status).toBe(0);
  expect([onGitHub("Notes/B.md"), onGitHub("Notes/c.md")]).toEqual(["theirs", "mine"]);
});

const lasting: [string, () => void, RegExp][] = [
  ["a lock that a crash left", () => { write(vault, ".git/index.lock", ""); }, /rm ".*\.git\/index\.lock"/],
  ["a file nobody may read", () => { chmodSync(path.join(vault, "Notes/Mine/b.md"), 0o000); }, /b\.md/],
  ["line ends that git refuses", () => { git(vault, "config", "core.autocrlf", "input"); git(vault, "config", "core.safecrlf", "true"); write(vault, "Notes/Mine/b.md", "a\r\nb\r\n"); }, /CRLF/],
  ["a filter that is not there", () => { git(vault, "config", "filter.odd.clean", "no-such-program"); git(vault, "config", "filter.odd.required", "true"); write(vault, ".gitattributes", "*.md filter=odd\n"); }, /no-such-program|filter/],
];
test.skipIf(process.getuid?.() === 0).each(lasting)("%s is logged at once and told when it lasts", (_, spoil, words) => {
  write(vault, "Notes/Mine/b.md", "b");
  spoil();
  const first = once();
  expect(first.status).toBe(0);
  expect(first.output).toMatch(/Git (could|says)/);
  expect(has(vault, notice)).toBe(false);
  expect(once({ VAULT_SYNC_PATIENCE_SECONDS: "0" }).status).toBe(1);
  expect(read(vault, notice)).toMatch(words);
  if (has(vault, ".git/index.lock")) {
    rmSync(path.join(vault, ".git/index.lock"));
    expect(once().status).toBe(0);
    expect(has(vault, notice)).toBe(false);
    expect(has(vault, ".git/learning-os-sync.since-changes")).toBe(false);
  }
});

test("a date in the future and a file that is always being written do not hold it up", () => {
  write(vault, "Notes/Mine/b.md", "b");
  const future = new Date(Date.now() + 86_400_000);
  utimesSync(path.join(vault, "Notes/Mine/b.md"), future, future);
  expect(once({ VAULT_SYNC_QUIET_SECONDS: "60" }).status).toBe(0);
  expect(onGitHub("Notes/Mine/b.md")).toBe("b");
  write(vault, "Notes/Mine/c.md", "c");
  once({ VAULT_SYNC_QUIET_SECONDS: "60" });
  expect(has(other, "Notes/Mine/c.md")).toBe(false);
  once({ VAULT_SYNC_QUIET_SECONDS: "60", VAULT_SYNC_PATIENCE_SECONDS: "0" });
  expect(onGitHub("Notes/Mine/c.md")).toBe("c");
});

test("a repository inside the vault is named, unless git ignores it", () => {
  const inside = path.join(vault, "Projects/tool");
  mkdirSync(inside, { recursive: true });
  git(inside, "init", "--quiet");
  expect(once().status).toBe(1);
  expect(read(vault, notice)).toContain("inside the vault: Projects/tool");
  write(inside, "a.md", "a");
  git(inside, "add", "-A");
  git(inside, "commit", "--quiet", "-m", "Inside");
  expect(once().status).toBe(1);
  write(vault, ".gitignore", "Projects/\n");
  expect(once().status).toBe(0);
  expect(git(`${root}/github.git`, "ls-tree", "-r", "main")).not.toContain("160000");
});

test("the learner's own git settings do not change what it does", () => {
  for (const [name, value] of [["status.showUntrackedFiles", "no"], ["merge.ff", "only"], ["branch.main.mergeOptions", "--squash --no-commit"], ["commit.gpgSign", "true"], ["merge.autoStash", "true"]] as const) git(vault, "config", name, value);
  write(vault, "Notes/Mine/b.md", "b");
  pushFromOutside("Notes/Auto/x.md", "x");
  expect(once().status).toBe(0);
  expect([onGitHub("Notes/Mine/b.md"), read(vault, "Notes/Auto/x.md")]).toEqual(["b", "x"]);
  expect(git(vault, "rev-list", "--parents", "-n", "1", "HEAD").split(" ")).toHaveLength(3);
});

test("a merge that is opened while it works is never committed", () => {
  write(vault, "Notes/Mine/a.md", "one\nMac\nthree\n");
  git(vault, "commit", "--quiet", "-am", "Mine");
  pushFromOutside("Notes/Mine/a.md", "one\noutside\nthree\n");
  git(vault, "fetch", "--quiet");
  write(vault, "Notes/Mine/b.md", "b");
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  // The learner starts it just when the script has looked and goes on to take in the changes.
  write(root, "bin/git", `#!/bin/bash\ncase " $* " in *" add --all "*) "${real}" -C "${vault}" merge -q origin/main >/dev/null 2>&1 ;; esac\nexec "${real}" "$@"\n`);
  chmodSync(`${root}/bin/git`, 0o755);
  const before = git(vault, "rev-parse", "HEAD");
  expect(once().status).toBe(1);
  expect(git(vault, "rev-parse", "HEAD")).toBe(before);
  expect(has(vault, ".git/MERGE_HEAD")).toBe(true);
  for (const step of ["git add -A", "git commit --no-edit", "git merge --abort", "deleted the file"]) expect(read(vault, notice)).toContain(step);
});

test.each([
  ["The requested URL returned error: 503", 0, null], ["ssh: connect to host x port 22: No route to host", 0, null], ["Operation too slow. Less than 1000 bytes/sec", 0, null],
  ["remote: error: GH006: Protected branch update failed", 1, "a rule of the repository"], ["! [remote rejected] main -> main (push declined due to repository rule violations)", 1, "a rule of the repository"],
  ["remote: Permission denied (publickey)", 1, "did not accept the login"], ["something new", 1, "could not exchange"],
])("git says %j", (words, status, told) => {
  write(root, "bin/git-remote-odd", `#!/bin/sh\necho '${words}' >&2\nexit 128\n`);
  chmodSync(`${root}/bin/git-remote-odd`, 0o755);
  git(vault, "remote", "set-url", "origin", "odd://x");
  expect(once().status).toBe(status);
  if (told) expect(read(vault, notice)).toContain(told);
  else expect(has(vault, notice)).toBe(false);
});

test("a slow line is given up", () => {
  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  write(root, "bin/git", `#!/bin/bash\ncase " $* " in *" fetch "*) echo "$GIT_SSH_COMMAND $*" >>"${root}/fetch.log" ;; esac\nexec "${real}" "$@"\n`);
  chmodSync(`${root}/bin/git`, 0o755);
  once();
  git(vault, "config", "core.sshCommand", "ssh -i key");
  once();
  const [plain, own] = readFileSync(`${root}/fetch.log`, "utf8").split("\n");
  expect(plain).toMatch(/^ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 .*http\.lowSpeedLimit=1000 -c http\.lowSpeedTime=30/);
  expect(own).toMatch(/^ssh -i key -o BatchMode=yes/);
});

test.runIf(process.platform === "darwin")("install describes the job and starts it; uninstall takes both away", () => {
  const plist = `${root}/Library/LaunchAgents/learning-os.vault-sync.plist`;
  const copy = `${root}/Library/Application Support/Learning OS/vault-sync`;
  write(vault, "Notes/Mine/first.md", "first");
  const installed = run(["install", process.platform === "darwin" ? vault.toUpperCase().replace(root.toUpperCase(), root) : vault], { VAULT_SYNC_QUIET_SECONDS: "0" });
  expect(installed.status).toBe(0);
  expect(installed.output).toContain("A first sync went well");
  for (const line of [".obsidian/workspace.json", ".trash/", ".DS_Store", "API key"]) expect(installed.output).toContain(line);
  expect(onGitHub("Notes/Mine/first.md")).toBe("first");
  const job = JSON.parse(execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist], { encoding: "utf8" })) as Record<string, unknown>;
  expect(job).toMatchObject({ Label: "learning-os.vault-sync", ProgramArguments: ["/bin/bash", copy, "once", vault], StartInterval: 120, RunAtLoad: true });
  expect(Object.keys(job["EnvironmentVariables"] as object)).toEqual(["PATH"]);
  write(vault, "Notes/Mine/b.md", "b");
  expect(spawnSync("/bin/bash", [copy, "once", vault], { env: environment() }).status).toBe(0);
  expect(onGitHub("Notes/Mine/b.md")).toBe("b");
  expect(run(["status"])).toMatchObject({ status: 0, output: expect.stringContaining("Nothing is in its way") as string });
  // From the copy itself, as an update would do it.
  expect(spawnSync("/bin/bash", [copy, "install", vault], { env: environment() }).status).toBe(0);
  const log = `${root}/Library/Logs/learning-os.vault-sync.log`;
  writeFileSync(log, "2027-01-05 10:00:00 line\n".repeat(600));
  once();
  expect(readFileSync(log, "utf8").split("\n")).toHaveLength(201);
  const moved = `${vault} moved`;
  renameSync(vault, moved);
  expect(run(["status"])).toMatchObject({ status: 1, output: expect.stringContaining("If the vault has moved") as string });
  renameSync(moved, vault);
  write(vault, notice, "# Vault sync stopped\n");
  expect(run(["uninstall"]).status).toBe(0);
  expect([plist, copy, log, path.dirname(copy), path.join(vault, notice)].filter((name) => existsSync(name))).toEqual([]);
  expect(readFileSync(`${root}/launchctl.log`, "utf8")).toMatch(/^bootout gui\/\d+\/learning-os\.vault-sync\nbootstrap gui\/\d+ .*\nprint .*\nbootout /);
  expect(run(["status"])).toMatchObject({ status: 1, output: "Not installed on this Mac.\n" });
});

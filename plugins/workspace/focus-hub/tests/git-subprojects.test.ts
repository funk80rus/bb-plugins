import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { repositoryWebUrl, scanSubprojects, updateSubproject } from "../lib/git-subprojects.ts";

// Submodules from a local folder are refused by default; only the tests need them.
Object.assign(process.env, {
  GIT_CONFIG_COUNT: "3",
  GIT_CONFIG_KEY_0: "protocol.file.allow",
  GIT_CONFIG_VALUE_0: "always",
  GIT_CONFIG_KEY_1: "user.name",
  GIT_CONFIG_VALUE_1: "Test",
  GIT_CONFIG_KEY_2: "user.email",
  GIT_CONFIG_VALUE_2: "test@example.com",
});

const roots: string[] = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function commit(repo: string, file: string, text: string) {
  writeFileSync(join(repo, file), text);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", `${file}: ${text}`);
}

/** A project with `tools/tool` cloned from a server that has a nested `lib`. */
function setup() {
  const base = mkdtempSync(join(tmpdir(), "subprojects-"));
  roots.push(base);
  const lib = join(base, "server", "lib");
  const server = join(base, "server", "tool");
  for (const repo of [lib, server]) {
    mkdirSync(repo, { recursive: true });
    git(repo, "init", "-q", "-b", "main");
    commit(repo, "a.txt", "1");
  }
  git(server, "submodule", "--quiet", "add", lib, "lib");
  git(server, "commit", "-qm", "lib");
  const root = join(base, "project");
  mkdirSync(join(root, "tools"), { recursive: true });
  git(root, "init", "-q", "-b", "main");
  git(root, "clone", "-q", "--recurse-submodules", server, "tools/tool");
  return { lib, server, root, tool: join(root, "tools", "tool") };
}

const one = async (root: string, fetch = true) => {
  const { subprojects } = await scanSubprojects(root, { fetch });
  assert.equal(subprojects.length, 1);
  return subprojects[0]!;
};

test("finds, checks and updates a clean subproject with its nested repository", async () => {
  const { lib, server, root, tool } = setup();
  assert.equal((await one(root)).state, "current");
  commit(lib, "a.txt", "2");
  git(join(server, "lib"), "pull", "-q", "origin", "main");
  commit(server, "a.txt", "2");
  assert.equal((await one(root, false)).state, "current", "no server is asked without a check");
  const found = await one(root);
  assert.deepEqual([found.path, found.state, found.behind, found.nested], ["tools/tool", "behind", 1, ["lib"]]);
  writeFileSync(join(tool, ".DS_Store"), "x");
  const updated = await updateSubproject(root, "tools/tool", { allowUntracked: false });
  assert.equal(updated.state, "current");
  assert.equal(updated.branch, "main");
  assert.equal(readFileSync(join(tool, "a.txt"), "utf8"), "2");
  assert.equal(readFileSync(join(tool, "lib", "a.txt"), "utf8"), "2");
});

test("never touches the user's edits, commits or files", async () => {
  const { server, root, tool } = setup();
  commit(server, "a.txt", "2");
  commit(server, "new.txt", "server");
  const head = git(tool, "rev-parse", "HEAD");
  const refuse = async (state: string, allowUntracked: boolean) => {
    assert.equal((await one(root)).state, state);
    assert.equal((await updateSubproject(root, "tools/tool", { allowUntracked })).state, state);
    assert.equal(git(tool, "rev-parse", "HEAD"), head);
  };

  writeFileSync(join(tool, "a.txt"), "mine");
  await refuse("modified", true);
  assert.equal(readFileSync(join(tool, "a.txt"), "utf8"), "mine");
  git(tool, "checkout", "-q", "a.txt");

  writeFileSync(join(tool, "lib", "a.txt"), "mine");
  await refuse("modified", true);
  git(join(tool, "lib"), "checkout", "-q", "a.txt");

  // A new file with the name of an incoming one: git itself refuses.
  writeFileSync(join(tool, "new.txt"), "mine");
  await refuse("untracked", false);
  await assert.rejects(updateSubproject(root, "tools/tool", { allowUntracked: true }), /overwritten/);
  assert.equal(readFileSync(join(tool, "new.txt"), "utf8"), "mine");
  assert.equal(git(tool, "rev-parse", "HEAD"), head);

  rmSync(join(tool, "new.txt"));
  writeFileSync(join(tool, "other.txt"), "mine");
  assert.equal((await updateSubproject(root, "tools/tool", { allowUntracked: true })).state, "current");
  assert.equal(readFileSync(join(tool, "other.txt"), "utf8"), "mine");

  commit(tool, "b.txt", "mine");
  commit(server, "a.txt", "3");
  const own = git(tool, "rev-parse", "HEAD");
  assert.equal((await updateSubproject(root, "tools/tool", { allowUntracked: true })).state, "own-commits");
  assert.equal(git(tool, "rev-parse", "HEAD"), own);
});

test("puts everything back when a nested repository cannot follow", async () => {
  const { lib, server, root, tool } = setup();
  commit(join(server, "lib"), "a.txt", "never pushed");
  commit(server, "a.txt", "2");
  assert.ok(existsSync(lib));
  const head = git(tool, "rev-parse", "HEAD");
  await assert.rejects(updateSubproject(root, "tools/tool", { allowUntracked: false }), /nothing was changed/);
  assert.equal(git(tool, "rev-parse", "HEAD"), head);
  assert.equal(git(tool, "status", "--porcelain"), "");
});

test("skips scratch folders, repositories without a server and the project's own worktrees", async () => {
  const { server, root } = setup();
  commit(root, "p.txt", "1");
  git(root, "clone", "-q", server, "tmp/tool");
  git(root, "clone", "-q", server, "node_modules/tool");
  git(root, "init", "-q", "local-only");
  git(root, "worktree", "add", "-q", "side");
  mkdirSync(join(root, "broken"));
  writeFileSync(join(root, "broken", ".git"), "not a repository");
  assert.equal((await one(root)).path, "tools/tool");
});

test("a server that does not answer leaves the known state and says so", async () => {
  const { server, root } = setup();
  rmSync(server, { recursive: true });
  const found = await one(root);
  assert.equal(found.state, "current");
  assert.ok(found.error);
  await assert.rejects(updateSubproject(root, "../server", { allowUntracked: false }), /outside/);
});

test("finds a start command the repository advertises", async () => {
  const { root, tool } = setup();
  assert.equal((await one(root, false)).startCommand, null);
  writeFileSync(join(tool, "package.json"), JSON.stringify({ scripts: { dev: "vite" } }));
  writeFileSync(join(tool, "pnpm-lock.yaml"), "");
  assert.equal((await one(root, false)).startCommand, "pnpm run dev");
  rmSync(join(tool, "package.json"));
  rmSync(join(tool, "pnpm-lock.yaml"));
  writeFileSync(join(tool, "main.py"), "");
  const python = (await one(root, false)).startCommand;
  assert.ok(python?.includes("python") && python.endsWith("main.py"), python ?? "no command");
});

test("addresses lose credentials", () => {
  assert.equal(repositoryWebUrl("https://user:token@github.com/a/b.git"), "https://github.com/a/b");
  assert.equal(repositoryWebUrl("git@github.com:a/b.git"), "https://github.com/a/b");
  assert.equal(repositoryWebUrl("ssh://git@github.com/a/b"), "https://github.com/a/b");
  assert.equal(repositoryWebUrl("/some/folder"), null);
});

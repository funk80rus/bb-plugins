import { execFile } from "node:child_process";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Subproject, SubprojectScan, SubprojectState } from "../host-contract";

const MAX_DEPTH = 6;
const MAX_FOLDERS = 20_000;
const PARALLEL = 4;
const LOCAL_TIMEOUT_MS = 30_000;
const NETWORK_TIMEOUT_MS = 120_000;

/** Dependencies, build output and scratch folders; hidden folders are skipped too. */
const SKIPPED_FOLDERS = new Set([
  "node_modules",
  "venv",
  "env",
  "__pycache__",
  "tmp",
  "temp",
  "cache",
  "dist",
  "build",
  "target",
  "Pods",
  "DerivedData",
  "Intermediate",
  "DerivedDataCache",
  "Saved",
]);

interface GitOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Drop a user name or token that an address may carry. */
function withoutCredentials(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, "$1");
}

function git(cwd: string, args: string[], options: GitOptions = {}): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      "git",
      // The user's or the repository's hooks are not part of a check or an update.
      ["-c", "core.hooksPath=/dev/null", ...args],
      {
        cwd,
        signal: options.signal,
        timeout: options.timeoutMs ?? LOCAL_TIMEOUT_MS,
        maxBuffer: 32 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: "0",
          // Nobody can answer a question here: fail instead of hanging.
          GIT_TERMINAL_PROMPT: "0",
          GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
          LC_ALL: "C",
        },
      },
      (error, stdout, stderr) => {
        if (!error) return done(stdout);
        const detail = error.killed
          ? "git took too long"
          : withoutCredentials(stderr.trim() || error.message);
        fail(new Error(detail.slice(0, 600)));
      },
    );
  });
}

async function tryGit(cwd: string, args: string[], options?: GitOptions): Promise<string | null> {
  try {
    return (await git(cwd, args, options)).trim();
  } catch {
    options?.signal?.throwIfAborted();
    return null;
  }
}

async function mapLimited<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return results;
}

/** Folders under `root` that hold a `.git`; a found repository is not entered. */
async function findRepositories(
  root: string,
  signal?: AbortSignal,
): Promise<{ folders: string[]; truncated: boolean }> {
  const folders: string[] = [];
  let level = [root];
  let seen = 0;
  for (let depth = 0; depth <= MAX_DEPTH && level.length > 0; depth++) {
    signal?.throwIfAborted();
    const next: string[] = [];
    for (let start = 0; start < level.length; start += 32) {
      const batch = level.slice(start, start + 32);
      const listings = await Promise.all(
        batch.map((folder) => readdir(folder, { withFileTypes: true }).catch(() => [])),
      );
      for (const [index, entries] of listings.entries()) {
        const folder = batch[index]!;
        if (folder !== root && entries.some((entry) => entry.name === ".git")) {
          folders.push(folder);
          continue;
        }
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          if (entry.name.startsWith(".") || SKIPPED_FOLDERS.has(entry.name)) continue;
          next.push(join(folder, entry.name));
        }
      }
      seen += batch.length;
      if (seen > MAX_FOLDERS) return { folders, truncated: true };
    }
    level = next;
  }
  return { folders, truncated: false };
}

/** `upstream` is the original in a fork setup, so it wins over `origin`. */
async function mainRemote(folder: string, signal?: AbortSignal): Promise<string | null> {
  const names = ((await tryGit(folder, ["remote"], { signal })) ?? "").split("\n").filter(Boolean);
  for (const name of ["upstream", "origin"]) if (names.includes(name)) return name;
  return names[0] ?? null;
}

export function repositoryWebUrl(address: string): string | null {
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(address);
  let host: string;
  let path: string;
  if (scp) {
    [, host, path] = scp as unknown as [string, string, string];
  } else {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return null;
    }
    if (!["https:", "http:", "ssh:", "git:"].includes(url.protocol)) return null;
    host = url.hostname;
    path = url.pathname;
  }
  const clean = path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/, "");
  return clean ? `https://${host}/${clean}` : null;
}

/** The server branch this checkout follows, as a remote-tracking ref. */
async function targetRef(folder: string, remote: string, signal?: AbortSignal): Promise<string | null> {
  const tracked = await tryGit(folder, ["rev-parse", "--symbolic-full-name", "@{upstream}"], { signal });
  if (tracked?.startsWith(`refs/remotes/${remote}/`)) return tracked;
  const main = await tryGit(folder, ["symbolic-ref", `refs/remotes/${remote}/HEAD`], { signal });
  const candidates = [main, `refs/remotes/${remote}/main`, `refs/remotes/${remote}/master`];
  for (const ref of candidates) {
    if (ref && (await tryGit(folder, ["rev-parse", "--verify", "--quiet", ref], { signal }))) return ref;
  }
  return null;
}

async function localChanges(folder: string, signal?: AbortSignal) {
  const status = await git(folder, ["status", "--porcelain", "-z", "--no-renames"], { signal });
  let modified = 0;
  let untracked = 0;
  for (const entry of status.split("\0")) {
    if (!entry || basename(entry.slice(3)) === ".DS_Store") continue;
    if (entry.startsWith("??")) untracked++;
    else modified++;
  }
  return { modified, untracked };
}

async function count(folder: string, args: string[], signal?: AbortSignal): Promise<number> {
  return Number((await git(folder, ["rev-list", "--count", ...args], { signal })).trim());
}

async function isAncestor(folder: string, ref: string, signal?: AbortSignal): Promise<boolean> {
  return (await tryGit(folder, ["merge-base", "--is-ancestor", "HEAD", ref], { signal })) !== null;
}

function classify(facts: {
  hasTarget: boolean;
  behind: number;
  ownCommits: number;
  modified: number;
  untracked: number;
  straight: boolean;
}): SubprojectState {
  if (!facts.hasTarget) return "unknown";
  if (facts.behind === 0) return "current";
  if (facts.modified > 0) return "modified";
  if (facts.ownCommits > 0) return "own-commits";
  if (!facts.straight) return "diverged";
  return facts.untracked > 0 ? "untracked" : "behind";
}

async function lastFetchAt(folder: string, signal?: AbortSignal): Promise<number | null> {
  const path = await tryGit(folder, ["rev-parse", "--git-path", "FETCH_HEAD"], { signal });
  if (!path) return null;
  return stat(resolve(folder, path)).then(
    (info) => info.mtimeMs,
    () => null,
  );
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function packageManager(folder: string): Promise<string> {
  for (const [lock, manager] of [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lockb", "bun"],
    ["bun.lock", "bun"],
  ] as const) {
    if (await exists(join(folder, lock))) return manager;
  }
  return "npm";
}

/** A start command a repository advertises through its own files, or null. */
async function detectStartCommand(folder: string): Promise<string | null> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
    const scripts =
      typeof manifest === "object" && manifest !== null && "scripts" in manifest
        ? (manifest as { scripts?: unknown }).scripts
        : null;
    if (typeof scripts === "object" && scripts !== null) {
      const names = scripts as Record<string, unknown>;
      const script = ["dev", "start", "serve"].find(
        (name) => typeof names[name] === "string" && (names[name] as string).trim().length > 0,
      );
      if (script) {
        const manager = await packageManager(folder);
        return manager === "npm" && script === "start"
          ? "npm start"
          : `${manager} run ${script}`;
      }
    }
  } catch {
    // Not a Node project.
  }
  if (await exists(join(folder, "main.py"))) {
    const pythons =
      process.platform === "win32"
        ? [".venv\\Scripts\\python.exe", "venv\\Scripts\\python.exe"]
        : [".venv/bin/python", "venv/bin/python"];
    for (const python of pythons) {
      if (await exists(join(folder, python))) return `${python} main.py`;
    }
    return process.platform === "win32" ? "python main.py" : "python3 main.py";
  }
  return null;
}

async function describe(
  root: string,
  folder: string,
  remote: string,
  error: string | null,
  signal?: AbortSignal,
): Promise<Subproject> {
  const [address, branch, head, target, changes, nestedList, checkedAt, startCommand] =
    await Promise.all([
      tryGit(folder, ["remote", "get-url", remote], { signal }),
      tryGit(folder, ["symbolic-ref", "--short", "--quiet", "HEAD"], { signal }),
      git(folder, ["rev-parse", "HEAD"], { signal }),
      targetRef(folder, remote, signal),
      localChanges(folder, signal),
      tryGit(folder, ["submodule", "status", "--recursive"], { signal }),
      lastFetchAt(folder, signal),
      detectStartCommand(folder),
    ]);
  const [behind, ownCommits, straight, base] = await Promise.all([
    target ? count(folder, [`HEAD..${target}`], signal) : 0,
    count(folder, ["HEAD", "--not", `--remotes=${remote}`], signal),
    target ? isAncestor(folder, target, signal) : false,
    target ? tryGit(folder, ["merge-base", "HEAD", target], { signal }) : null,
  ]);
  const webUrl = address ? repositoryWebUrl(address) : null;
  const targetHead = target && behind > 0 ? await tryGit(folder, ["rev-parse", target], { signal }) : null;
  return {
    path: relative(root, folder).split(sep).join("/"),
    name: webUrl ? basename(webUrl) : basename(folder),
    webUrl,
    compareUrl:
      webUrl?.startsWith("https://github.com/") && base && targetHead
        ? `${webUrl}/compare/${base.slice(0, 12)}...${targetHead.slice(0, 12)}`
        : null,
    branch: branch || null,
    head: head.trim().slice(0, 8),
    targetBranch: target?.replace(`refs/remotes/${remote}/`, "") ?? null,
    behind,
    ownCommits,
    modifiedFiles: changes.modified,
    untrackedFiles: changes.untracked,
    nested: (nestedList ?? "")
      .split("\n")
      .map((line) => /^[ +\-U]?[0-9a-f]{40,}\s+(.+?)(?:\s+\([^)]*\))?$/.exec(line)?.[1])
      .filter((path): path is string => Boolean(path)),
    startCommand,
    state: classify({
      hasTarget: target !== null,
      behind,
      ownCommits,
      modified: changes.modified,
      untracked: changes.untracked,
      straight,
    }),
    checkedAt,
    error,
  };
}

async function fetchRemote(folder: string, remote: string, signal?: AbortSignal): Promise<void> {
  await git(folder, ["fetch", "--quiet", "--no-recurse-submodules", remote], {
    signal,
    timeoutMs: NETWORK_TIMEOUT_MS,
  });
  // The project may have renamed its main branch.
  await tryGit(folder, ["remote", "set-head", remote, "--auto"], {
    signal,
    timeoutMs: NETWORK_TIMEOUT_MS,
  });
}

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** A real repository of its own, with a server to follow; its remote, or null. */
async function followedRemote(
  folder: string,
  projectGitDir: string | null,
  signal?: AbortSignal,
): Promise<string | null> {
  const top = await tryGit(folder, ["rev-parse", "--show-toplevel"], { signal });
  if (!top || (await realpath(top)) !== (await realpath(folder))) return null;
  const gitDir = await commonGitDir(folder, signal);
  // Another worktree of the project itself is not a subproject.
  if (gitDir !== null && gitDir === projectGitDir) return null;
  if (!(await tryGit(folder, ["rev-parse", "--verify", "--quiet", "HEAD"], { signal }))) return null;
  return mainRemote(folder, signal);
}

async function commonGitDir(folder: string, signal?: AbortSignal): Promise<string | null> {
  const dir = await tryGit(folder, ["rev-parse", "--git-common-dir"], { signal });
  return dir ? realpath(resolve(folder, dir)).catch(() => null) : null;
}

export async function scanSubprojects(
  root: string,
  { fetch, signal }: { fetch: boolean; signal?: AbortSignal },
): Promise<SubprojectScan> {
  const { folders, truncated } = await findRepositories(root, signal);
  const projectGitDir = await commonGitDir(root, signal);
  const found = await mapLimited(folders, async (folder) => {
    const remote = await followedRemote(folder, projectGitDir, signal);
    if (!remote) return null;
    let error: string | null = null;
    if (fetch) {
      try {
        await fetchRemote(folder, remote, signal);
      } catch (cause) {
        signal?.throwIfAborted();
        error = messageOf(cause);
      }
    }
    return describe(root, folder, remote, error, signal);
  });
  return {
    subprojects: found
      .filter((item): item is Subproject => item !== null)
      .sort((a, b) => a.path.localeCompare(b.path)),
    truncated,
  };
}

/**
 * Move a checkout forward to its server branch. Refuses whenever something of
 * the user's could be affected, and puts everything back when the nested
 * repositories cannot follow.
 */
export async function updateSubproject(
  root: string,
  path: string,
  { allowUntracked, signal }: { allowUntracked: boolean; signal?: AbortSignal },
): Promise<Subproject> {
  const folder = resolve(root, path);
  const inside = relative(resolve(root), folder);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) {
    throw new Error("The subproject is outside the project folder.");
  }
  const remote = await followedRemote(folder, await commonGitDir(root, signal), signal);
  if (!remote) throw new Error("This folder is no longer a repository with a server.");

  await fetchRemote(folder, remote, signal);
  const before = await describe(root, folder, remote, null, signal);
  if (before.state === "current") return before;
  if (before.state !== "behind" && !(before.state === "untracked" && allowUntracked)) {
    // Something changed since the list was shown: let it show the new state.
    return before;
  }
  const target = await targetRef(folder, remote, signal);
  if (!target) throw new Error("The server branch is unknown.");

  const oldHead = (await git(folder, ["rev-parse", "HEAD"], { signal })).trim();
  const oldNested = (await tryGit(folder, ["submodule", "status", "--recursive"], { signal })) ?? "";
  // Folders the user never downloaded stay that way.
  const init = oldNested.split("\n").some((line) => line.startsWith("-")) ? [] : ["--init"];
  const moveNested = () =>
    git(folder, ["submodule", "update", ...init, "--recursive"], { timeoutMs: 10 * 60_000 });

  // From here on the call's cancellation is ignored: stopping halfway would
  // leave the checkout between two versions.
  await git(folder, ["-c", "merge.autoStash=false", "merge", "--ff-only", "--quiet", target], {
    timeoutMs: NETWORK_TIMEOUT_MS,
  });
  try {
    await moveNested();
  } catch (cause) {
    await git(folder, ["reset", "--keep", "--quiet", oldHead]);
    await tryGit(folder, ["submodule", "update", "--recursive"], { timeoutMs: NETWORK_TIMEOUT_MS });
    throw new Error(`Nested repositories could not be updated, so nothing was changed: ${messageOf(cause)}`);
  }
  return describe(root, folder, remote, null);
}

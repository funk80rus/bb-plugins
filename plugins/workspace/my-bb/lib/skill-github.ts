// Installs and updates skills from public GitHub repositories. Nothing from a
// repository is run: git only downloads files, with the user's git settings,
// hooks, filters and sign-ins left out.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  compareFolders,
  exists,
  fileChangeSchema,
  hashFolder,
  readFrontmatter,
  replaceFolder,
} from "./skill-files";
import type { SkillSource } from "./skill-sources";
import type { SkillStore } from "./skill-store";
import { folders, type SkillSwitch } from "./skill-switch";

const SKILLS = join(homedir(), ".agents", "skills");
const GIT_TIMEOUT_MS = 60_000;
/** A download is dropped when the user leaves the dialog open. */
const CHECKOUT_LIFETIME_MS = 30 * 60_000;
const MAX_SKILLS = 500;
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

export const foundSkillSchema = z.object({
  path: z.string(),
  name: z.string(),
  description: z.string(),
  /** The user's skill it would replace; null installs a new one. */
  filePath: z.string().nullable(),
  /** Why it can't be installed. */
  problem: z.string().nullable(),
});
export type FoundSkill = z.infer<typeof foundSkillSchema>;

export const checkoutSchema = z.object({
  id: z.string(),
  repo: z.string(),
  ref: z.string(),
  skills: z.array(foundSkillSchema),
});

export const reviewSchema = z.object({
  changes: z.array(fileChangeSchema),
  /** The installed skill was edited here, or was never linked to GitHub. */
  replacesEdits: z.boolean(),
});

/** Every skill a repository holds, as last seen; installed or not. */
export const repoSkillSchema = z.object({
  path: z.string(),
  name: z.string(),
  description: z.string(),
});
export type RepoSkill = z.infer<typeof repoSkillSchema>;
const repoListingSchema = z.object({
  repo: z.string(),
  ref: z.string(),
  skills: z.array(repoSkillSchema),
  /** When GitHub was last asked; null until the first check. */
  checkedAt: z.number().nullable(),
});
type RepoListing = z.infer<typeof repoListingSchema>;
const REPOS_KEY = "githubRepos";
const repoKey = (repo: string, ref: string) => `${repo}@${ref}`;

/** SKILL.md folders in a downloaded commit, files or not. */
async function skillPaths(folder: string): Promise<string[]> {
  return (await git(["ls-tree", "-r", "-z", "FETCH_HEAD"], folder))
    .split("\0")
    .filter((row) => row.startsWith("100"))
    .map((row) => row.slice(row.indexOf("\t") + 1))
    .filter((path) => /(^|\/)SKILL\.md$/.test(path))
    .map((path) => path.replace(/\/?SKILL\.md$/, ""))
    .slice(0, MAX_SKILLS);
}

interface Checkout {
  repo: string;
  ref: string;
  folder: string;
  skills: (FoundSkill & { tree: string })[];
  timer: NodeJS.Timeout;
}

function git(args: string[], cwd?: string): Promise<string> {
  const settings = [
    "credential.helper=",
    "protocol.allow=never",
    "protocol.https.allow=always",
    "core.hooksPath=/dev/null",
    "core.symlinks=false",
  ].flatMap((setting) => ["-c", setting]);
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      [...settings, ...args],
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: 50_000_000,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          HTTPS_PROXY: process.env.HTTPS_PROXY,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_TERMINAL_PROMPT: "0",
          LC_ALL: "C",
        },
      },
      (error, stdout, stderr) => {
        if (error === null) return resolve(stdout);
        if (error.killed) {
          return reject(new Error("GitHub took longer than a minute. Try again."));
        }
        if (/could not read Username|not found/i.test(stderr)) {
          return reject(new Error("Repository not found, or it is private."));
        }
        if (/couldn't find remote ref|not our ref/i.test(stderr)) {
          return reject(new Error("This branch, tag or commit was not found."));
        }
        reject(new Error(stderr.trim().split("\n").at(-1) || error.message));
      },
    );
  });
}

const urlOf = (repo: string) => `https://github.com/${repo}.git`;

/** Reads owner/repo and links to a repository, folder or file. */
async function parseLink(link: string) {
  const invalid = new Error(
    "Paste a GitHub link, such as https://github.com/owner/repo or owner/repo.",
  );
  let text = link.trim();
  if (REPO.test(text)) text = `https://github.com/${text}`;
  if (text.startsWith("github.com/")) text = `https://${text}`;
  if (!URL.canParse(text)) throw invalid;
  const url = new URL(text);
  if (!/^(www\.)?github\.com$/.test(url.hostname)) throw invalid;
  const [owner, name, kind, ...rest] = url.pathname
    .split("/")
    .filter((part) => part !== "")
    .map(decodeURIComponent);
  const repo = `${owner}/${name?.replace(/\.git$/, "")}`;
  if (!REPO.test(repo)) throw invalid;
  if ((kind !== "tree" && kind !== "blob") || rest.length === 0) {
    return { repo, ref: "HEAD", path: "" };
  }
  // A branch name may contain slashes, so ask GitHub which names exist.
  const refs = (await git(["ls-remote", "--heads", "--tags", urlOf(repo)]))
    .split("\n")
    .map((row) => row.split("\t")[1]?.replace(/^refs\/(heads|tags)\//, ""));
  const target = rest.join("/");
  const ref =
    refs
      .filter((item) => item !== undefined)
      .filter((item) => target === item || target.startsWith(`${item}/`))
      .sort((a, b) => b.length - a.length)[0] ?? rest[0]!;
  return {
    repo,
    ref,
    path: target.slice(ref.length + 1).replace(/(^|\/)SKILL\.md$/, ""),
  };
}

/** Downloads one commit; `bare` leaves out the files. */
async function download(repo: string, ref: string, bare: boolean) {
  if (!/^[^-\s][^\s:]*$/.test(ref)) throw new Error("Invalid branch name.");
  const folder = await realpath(await mkdtemp(join(tmpdir(), "my-bb-github-")));
  try {
    await git(["init", "--quiet", "--template="], folder);
    await git(["remote", "add", "origin", urlOf(repo)], folder);
    await git(
      [
        "fetch",
        "--quiet",
        "--depth=1",
        "--no-tags",
        ...(bare ? ["--filter=blob:none"] : []),
        "origin",
        ref,
      ],
      folder,
    );
    if (!bare) await git(["checkout", "--quiet", "FETCH_HEAD"], folder);
    return folder;
  } catch (cause) {
    await rm(folder, { recursive: true, force: true });
    throw cause;
  }
}

const treeOf = (folder: string, path: string) =>
  git(["rev-parse", "--verify", `FETCH_HEAD:${path}`], folder).then(
    (hash) => hash.trim(),
    () => null,
  );

export function createSkillGithub(
  bb: BbPluginApi,
  skills: SkillSwitch,
  store: SkillStore,
) {
  const checkouts = new Map<string, Checkout>();

  const readRepos = async (): Promise<Record<string, RepoListing>> => {
    const raw = await bb.storage.kv.get<unknown>(REPOS_KEY);
    const parsed = z.record(z.string(), repoListingSchema).safeParse(raw ?? {});
    return parsed.success ? parsed.data : {};
  };
  // Repositories are checked in parallel; their writes go one at a time.
  let writes: Promise<unknown> = Promise.resolve();
  /** Merges a fresh listing; names and descriptions seen before are kept. */
  function saveListing(
    repo: string,
    ref: string,
    skills: RepoSkill[],
    checked: boolean,
    partial: boolean,
  ): Promise<void> {
    const work = () => writeListing(repo, ref, skills, checked, partial);
    const result = writes.then(work, work);
    writes = result.catch(() => undefined);
    return result;
  }
  async function writeListing(
    repo: string,
    ref: string,
    skills: RepoSkill[],
    checked: boolean,
    partial: boolean,
  ): Promise<void> {
    const all = await readRepos();
    const key = repoKey(repo, ref);
    const before = all[key];
    const known = new Map((before?.skills ?? []).map((skill) => [skill.path, skill]));
    const merged = skills.map((skill) => {
      const old = known.get(skill.path);
      return old !== undefined && skill.description === "" ? old : skill;
    });
    // A link to one folder lists only part of the repository.
    const next = partial
      ? [...(before?.skills ?? []).filter((s) => !merged.some((m) => m.path === s.path)), ...merged]
      : merged;
    all[key] = {
      repo,
      ref,
      skills: next.sort((a, b) => a.name.localeCompare(b.name)),
      checkedAt: checked ? Date.now() : (before?.checkedAt ?? null),
    };
    await bb.storage.kv.set(REPOS_KEY, all);
  }

  function close(id: string): void {
    const checkout = checkouts.get(id);
    if (checkout === undefined) return;
    clearTimeout(checkout.timer);
    checkouts.delete(id);
    void rm(checkout.folder, { recursive: true, force: true });
  }
  bb.onDispose(() => {
    for (const id of checkouts.keys()) close(id);
  });

  async function findSkills(
    folder: string,
    repo: string,
    within: string,
  ): Promise<Checkout["skills"]> {
    const entries = (await git(["ls-tree", "-r", "-z", "FETCH_HEAD"], folder))
      .split("\0")
      .filter((row) => row !== "")
      .map((row) => ({
        mode: row.slice(0, 6),
        path: row.slice(row.indexOf("\t") + 1),
      }));
    const isInstalled = async (filePath: string) =>
      (await exists(folders(filePath).on)) ||
      (await exists(folders(filePath).off));
    const linkedPaths = new Map<string, string>();
    for (const [filePath, source] of Object.entries(
      await store.sources.read(),
    )) {
      if (source.repo === repo && (await isInstalled(filePath))) {
        linkedPaths.set(source.path, filePath);
      }
    }
    const paths = entries
      .filter(({ mode, path }) => mode.startsWith("100") && /(^|\/)SKILL\.md$/.test(path))
      .map(({ path }) => path.replace(/\/?SKILL\.md$/, ""))
      .filter(
        (path) =>
          within === "" || path === within || path.startsWith(`${within}/`),
      );
    return Promise.all(
      paths.slice(0, MAX_SKILLS).map(async (path) => {
        const text = await readFile(join(folder, path, "SKILL.md"), "utf8");
        const { name: declared, description } = readFrontmatter(text);
        const fallback = basename(path === "" ? repo : path);
        const name = NAME.test(declared) ? declared : fallback;
        // The user's copy that came from here, or one with the same name.
        const linked = linkedPaths.get(path);
        const sameName = join(SKILLS, name, "SKILL.md");
        const prefix = path === "" ? "" : `${path}/`;
        const special = entries.some(
          (entry) =>
            entry.path.startsWith(prefix) && !entry.mode.startsWith("100"),
        );
        return {
          path,
          name,
          description,
          filePath: linked ?? ((await isInstalled(sameName)) ? sameName : null),
          problem: special
            ? "Contains links or submodules, which My BB does not install."
            : NAME.test(name)
              ? null
              : "Its name has characters that agents do not accept.",
          tree: (await treeOf(folder, path)) ?? "",
        };
      }),
    );
  }

  async function open(repo: string, ref: string, path: string) {
    const folder = await download(repo, ref, false);
    try {
      const found = await findSkills(folder, repo, path);
      if (found.length === 0) {
        throw new Error("No skills found there: no folder has a SKILL.md.");
      }
      await saveListing(
        repo,
        ref,
        found.map(({ path: skillPath, name, description }) => ({
          path: skillPath,
          name,
          description,
        })),
        false,
        path !== "",
      );
      const id = randomUUID();
      checkouts.set(id, {
        repo,
        ref,
        folder,
        skills: found,
        timer: setTimeout(() => close(id), CHECKOUT_LIFETIME_MS),
      });
      return {
        id,
        repo,
        ref,
        skills: found.map(({ tree: _tree, ...skill }) => skill),
      };
    } catch (cause) {
      await rm(folder, { recursive: true, force: true });
      throw cause;
    }
  }

  function pick(id: string, path: string) {
    const checkout = checkouts.get(id);
    const skill = checkout?.skills.find((item) => item.path === path);
    if (checkout === undefined || skill === undefined) {
      throw new Error("This download expired. Open the link again.");
    }
    if (skill.problem !== null) throw new Error(skill.problem);
    return { checkout, skill, from: join(checkout.folder, path) };
  }

  /** Reads one skill of a repository from a download of its own. */
  async function withSkill<T>(
    repo: string,
    name: string,
    work: (folder: string) => Promise<T>,
  ): Promise<T> {
    if (!REPO.test(repo)) throw new Error("This skill is not on GitHub.");
    const folder = await download(repo, "HEAD", false);
    try {
      const paths = await skillPaths(folder);
      const named = await Promise.all(
        paths.map(async (path) => {
          const text = await readFile(join(folder, path, "SKILL.md"), "utf8");
          return readFrontmatter(text).name === name;
        }),
      );
      const path =
        paths.find((_, index) => named[index]) ??
        paths.find((item) => basename(item) === name);
      if (path === undefined) {
        throw new Error(`${name} was not found in ${repo} on GitHub.`);
      }
      return await work(join(folder, path));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  async function review(id: string, path: string) {
    const { skill, from } = pick(id, path);
    if (skill.filePath === null) {
      return { changes: await compareFolders(null, from), replacesEdits: false };
    }
    const { folder } = await skills.find(skill.filePath);
    const source = (await store.sources.read())[skill.filePath];
    return {
      changes: await compareFolders(folder, from),
      replacesEdits: source?.files !== (await hashFolder(folder)),
    };
  }

  async function install(id: string, path: string): Promise<void> {
    const { checkout, skill, from } = pick(id, path);
    const filePath = skill.filePath ?? join(SKILLS, skill.name, "SKILL.md");
    let folder = folders(filePath).on;
    if (skill.filePath === null) {
      if ((await exists(folder)) || (await exists(folders(filePath).off))) {
        throw new Error(`There is already a skill named ${skill.name}.`);
      }
    } else {
      folder = (await skills.find(filePath)).folder;
      await store.saveVersion(filePath, "Before an update from GitHub");
    }
    await replaceFolder(from, folder);
    await store.sources.set(filePath, {
      repo: checkout.repo,
      ref: checkout.ref,
      path,
      tree: skill.tree,
      latestTree: skill.tree,
      files: await hashFolder(folder),
    });
    skill.filePath = filePath;
  }

  /** Looks at every linked skill; downloads only folder listings. */
  async function check() {
    const groups = new Map<string, [string, SkillSource][]>();
    for (const entry of Object.entries(await store.sources.read())) {
      const key = `${entry[1].repo}\n${entry[1].ref}`;
      groups.set(key, [...(groups.get(key) ?? []), entry]);
    }
    const latest: { filePath: string; tree: string }[] = [];
    const problems: string[] = [];
    await Promise.all(
      [...groups.values()].map(async (entries) => {
        const { repo, ref } = entries[0]![1];
        try {
          const folder = await download(repo, ref, true);
          try {
            const paths = await skillPaths(folder);
            await saveListing(
              repo,
              ref,
              paths.map((path) => ({
                path,
                name: basename(path === "" ? repo : path),
                description: "",
              })),
              true,
              false,
            );
            for (const [filePath, { path }] of entries) {
              const tree = await treeOf(folder, path);
              if (tree === null) {
                problems.push(`${repo}: ${path} is no longer there.`);
              } else latest.push({ filePath, tree });
            }
          } finally {
            await rm(folder, { recursive: true, force: true });
          }
        } catch (cause) {
          problems.push(
            `${repo}: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
      }),
    );
    return { latest, problems };
  }

  /** Repositories with skills installed here, and what else each one holds. */
  async function repos() {
    const sources = Object.entries(await store.sources.read());
    const listings = await readRepos();
    const out: {
      repo: string;
      ref: string;
      checkedAt: number | null;
      available: RepoSkill[];
    }[] = [];
    const keys = new Set(sources.map(([, s]) => repoKey(s.repo, s.ref)));
    for (const key of keys) {
      const [, first] = sources.find(([, s]) => repoKey(s.repo, s.ref) === key)!;
      const installed = new Set(
        sources
          .filter(([, s]) => repoKey(s.repo, s.ref) === key)
          .map(([, s]) => s.path),
      );
      const listing = listings[key];
      out.push({
        repo: first.repo,
        ref: first.ref,
        checkedAt: listing?.checkedAt ?? null,
        available: (listing?.skills ?? []).filter((skill) => !installed.has(skill.path)),
      });
    }
    return out.sort((a, b) => a.repo.localeCompare(b.repo));
  }

  return {
    repos,
    openLink: async (link: string) => {
      const { repo, ref, path } = await parseLink(link);
      return open(repo, ref, path);
    },
    openSource: async (filePath: string) => {
      const source = (await store.sources.read())[filePath];
      if (source === undefined) {
        throw new Error("This skill is not linked to GitHub.");
      }
      const checkout = await open(source.repo, source.ref, source.path);
      return {
        ...checkout,
        skills: checkout.skills.filter((skill) => skill.path === source.path),
      };
    },
    close,
    folderOf: (id: string, path: string) => pick(id, path).from,
    withSkill,
    review,
    install,
    check,
  };
}

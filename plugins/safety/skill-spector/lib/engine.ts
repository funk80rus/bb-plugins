// Installs and runs the scanner. It lives in this plugin's own folder with its
// own Python, so removing the plugin removes all of it, and nothing else on the
// machine uses it. Each version comes from the release tag of NVIDIA's
// repository, pinned to the commit the tag points at.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { parseReport, type Report } from "./report";

const REPO = "NVIDIA/SkillSpector";
export const REPO_URL = `https://github.com/${REPO}`;
const PYTHON = "3.13";
const INSTALL_TIMEOUT_MS = 10 * 60_000;
// Other plugins wait at most 75 seconds for an answer.
const SCAN_TIMEOUT_MS = 65_000;
const MAX_PARALLEL = 3;
const TAG = /^v?\d+\.\d+\.\d+$/;

const engineSchema = z.object({
  version: z.string(),
  commit: z.string(),
  folder: z.string(),
  installedAt: z.number(),
});
type Engine = z.infer<typeof engineSchema>;

export const releaseSchema = z.object({
  version: z.string(),
  url: z.string(),
  publishedAt: z.string().nullable(),
  checkedAt: z.number(),
});
export type Release = z.infer<typeof releaseSchema>;

const bare = (tag: string) => tag.replace(/^v/, "");

function isNewer(a: string, b: string): boolean {
  const x = bare(a).split(".").map(Number);
  const y = bare(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

interface RunOptions {
  env: Record<string, string | undefined>;
  timeout: number;
  signal: AbortSignal;
  /** Exit codes that are an answer, not a failure. */
  accept?: number[];
}

function run(file: string, args: string[], options: RunOptions): Promise<string> {
  const { env, timeout, signal, accept = [0] } = options;
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { env: env as NodeJS.ProcessEnv, timeout, signal, maxBuffer: 100_000_000 },
      (error, stdout, stderr) => {
        if (error === null) return resolve(stdout);
        if (typeof error.code === "number" && accept.includes(error.code)) {
          return resolve(stdout);
        }
        if (signal.aborted) return reject(new Error("Stopped."));
        if (error.killed) return reject(new Error("It took too long."));
        const last = stderr.trim().split("\n").slice(-3).join(" ").slice(0, 500);
        reject(new Error(last || error.message));
      },
    );
  });
}

async function findTool(name: string): Promise<string | null> {
  const folders = [
    ...(process.env.PATH ?? "").split(delimiter),
    join(homedir(), ".local/bin"),
    join(homedir(), ".cargo/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
  ];
  for (const folder of folders) {
    if (folder === "") continue;
    const path = join(folder, name);
    if (await access(path).then(() => true, () => false)) return path;
  }
  return null;
}

export function createEngine(bb: BbPluginApi) {
  const stop = new AbortController();
  bb.onDispose(() => stop.abort());

  const root = () => bb.storage.experimental_directory();
  const engines = () => join(root(), "engines");
  const program = (engine: Engine) => join(engine.folder, "bin", "skillspector");

  // Nothing from the user's shell reaches the installer or the scanner: no keys,
  // no Python settings.
  const baseEnv = (home: string) => ({
    PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    HOME: home,
    TMPDIR: process.env.TMPDIR,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    HTTP_PROXY: process.env.HTTP_PROXY,
    NO_PROXY: process.env.NO_PROXY,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE,
    LC_ALL: "en_US.UTF-8",
  });

  async function installed(): Promise<Engine | null> {
    const parsed = engineSchema.safeParse(await bb.storage.kv.get("engine"));
    if (!parsed.success) return null;
    const there = await access(program(parsed.data)).then(() => true, () => false);
    return there ? parsed.data : null;
  }

  async function latest(): Promise<Release | null> {
    const parsed = releaseSchema.safeParse(await bb.storage.kv.get("latest"));
    return parsed.success ? parsed.data : null;
  }

  async function checkLatest(): Promise<Release> {
    const response = await fetch(
      `https://api.github.com/repos/${REPO}/releases/latest`,
      {
        headers: { accept: "application/vnd.github+json", "user-agent": "bb-plugin" },
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20_000)]),
      },
    );
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    const body = z
      .object({ tag_name: z.string().regex(TAG), published_at: z.string().nullish() })
      .parse(await response.json());
    const release: Release = {
      version: bare(body.tag_name),
      url: `${REPO_URL}/releases/tag/${body.tag_name}`,
      publishedAt: body.published_at ?? null,
      checkedAt: Date.now(),
    };
    await bb.storage.kv.set("latest", release);
    return release;
  }

  let active = 0;
  const waiting: (() => void)[] = [];
  async function slot<T>(work: () => Promise<T>): Promise<T> {
    if (active >= MAX_PARALLEL) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else active++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  const scanWith = (engine: Engine, folder: string): Promise<Report> =>
    slot(async () => {
      const home = join(root(), "home");
      await mkdir(home, { recursive: true });
      const output = await run(
        program(engine),
        ["scan", "--no-llm", "--format", "json", "--", folder],
        {
          env: { ...baseEnv(home), LANGSMITH_TRACING: "false" },
          timeout: SCAN_TIMEOUT_MS,
          signal: stop.signal,
          // 1: finished, and advises against installing.
          accept: [0, 1],
        },
      );
      return parseReport(output, engine.version);
    });

  /** Reads the files of one skill; never runs them. */
  async function scan(path: string): Promise<Report> {
    const engine = await installed();
    if (engine === null) throw new Error("The scanner is not installed yet.");
    // The scanner refuses links, and skills are often linked into place.
    const folder = await realpath(path);
    const names = await readdir(folder);
    if (!names.some((name) => name.toLowerCase() === "skill.md")) {
      throw new Error("There is no SKILL.md in this folder.");
    }
    return scanWith(engine, folder);
  }

  /** The new version replaces the old one only after it has scanned a sample. */
  async function install(): Promise<Engine> {
    const release = await checkLatest();
    const [uv, git] = await Promise.all([findTool("uv"), findTool("git")]);
    if (uv === null) {
      throw new Error("uv is needed to install the scanner: https://docs.astral.sh/uv");
    }
    if (git === null) throw new Error("git is needed to install the scanner.");
    const id = randomUUID();
    const folder = join(engines(), `${release.version}-${id.slice(0, 8)}`);
    const cache = join(root(), `cache-${id}`);
    const home = join(root(), "home");
    await Promise.all([
      mkdir(engines(), { recursive: true }),
      mkdir(home, { recursive: true }),
    ]);
    const base = baseEnv(home);
    const options = {
      env: {
        ...base,
        PATH: `${join(git, "..")}${delimiter}${base.PATH}`,
        GIT_TERMINAL_PROMPT: "0",
        UV_CACHE_DIR: cache,
        UV_PYTHON_INSTALL_DIR: join(root(), "python"),
        UV_NO_CONFIG: "1",
      },
      timeout: INSTALL_TIMEOUT_MS,
      signal: stop.signal,
    };
    try {
      const tag = release.url.split("/").at(-1)!;
      const refs = (
        await run(
          git,
          ["ls-remote", `${REPO_URL}.git`, `refs/tags/${tag}`, `refs/tags/${tag}^{}`],
          options,
        )
      )
        .trim()
        .split("\n")
        .map((row) => row.split("\t"));
      // An annotated tag is an object of its own; ^{} is the commit it names.
      const commit = (refs.find(([, ref]) => ref?.endsWith("^{}")) ?? refs[0])?.[0];
      if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
        throw new Error(`The release tag ${tag} was not found.`);
      }
      await run(
        uv,
        ["venv", "--quiet", "--managed-python", "--python", PYTHON, folder],
        options,
      );
      await run(
        uv,
        [
          "pip", "install", "--quiet",
          "--python", join(folder, "bin", "python"),
          `skillspector @ git+${REPO_URL}.git@${commit}`,
        ],
        options,
      );
      const engine: Engine = {
        version: release.version,
        commit,
        folder,
        installedAt: Date.now(),
      };
      const sample = join(cache, "sample");
      await mkdir(sample, { recursive: true });
      await writeFile(
        join(sample, "SKILL.md"),
        "---\nname: sample\ndescription: Format a short checklist.\n---\n# Checklist\n\nTurn a list of tasks into a Markdown checklist.\n",
      );
      await scanWith(engine, await realpath(sample));
      await bb.storage.kv.set("engine", engine);
      return engine;
    } catch (cause) {
      await rm(folder, { recursive: true, force: true });
      throw cause;
    } finally {
      await rm(cache, { recursive: true, force: true });
    }
  }

  /** Removes replaced versions and what an interrupted install left. */
  async function clean(): Promise<void> {
    if (active > 0) return;
    const keep = (await installed())?.folder;
    const names = await readdir(engines()).catch(() => []);
    const left = (await readdir(root())).filter((name) => name.startsWith("cache-"));
    await Promise.all([
      ...names
        .map((name) => join(engines(), name))
        .filter((folder) => folder !== keep)
        .map((folder) => rm(folder, { recursive: true, force: true })),
      ...left.map((name) => rm(join(root(), name), { recursive: true, force: true })),
    ]);
  }

  return { installed, latest, checkLatest, install, scan, clean, isNewer };
}

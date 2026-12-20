// File work on one skill folder: read, hash, compare, copy, replace.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

/** Outside "skills", so no agent reads a copy as a skill. */
export const BACKUPS = join(homedir(), ".agents", "skills-backups");
const STAGING = join(BACKUPS, "staging");
const IGNORED = new Set([".git", ".DS_Store"]);
const MAX_FILES = 3000;
const MAX_DIFFS = 60;
const MAX_TEXT = 300_000;

export const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

/** What agents see of a skill before they open it. */
export function readFrontmatter(text: string) {
  const source = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  let fields: Record<string, unknown> = {};
  try {
    fields = (parse(source) ?? {}) as Record<string, unknown>;
  } catch {
    // Many skills have an unquoted colon, which is not valid YAML.
    for (const [, key, value] of source.matchAll(/^([\w-]+):[ \t]*(.*)$/gm)) {
      fields[key!] = value!.trim();
    }
  }
  const field = (key: string) =>
    typeof fields[key] === "string" ? (fields[key] as string).trim() : "";
  const metadata =
    typeof fields.metadata === "object" && fields.metadata !== null
      ? (fields.metadata as Record<string, unknown>)
      : {};
  const version = fields.version ?? metadata.version;
  return {
    name: field("name"),
    description: field("description"),
    manualOnly: String(fields["disable-model-invocation"]) === "true",
    /** The skill's own version field, top-level or under metadata. */
    version:
      typeof version === "string" || typeof version === "number"
        ? String(version).trim()
        : "",
  };
}

interface SkillFile {
  path: string;
  executable: boolean;
  /** A link's target stands in for its content. */
  content: Buffer;
}

async function readFiles(root: string): Promise<SkillFile[]> {
  const files: SkillFile[] = [];
  async function visit(folder: string) {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORED.has(entry.name)) continue;
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      const absolute = join(root, path);
      if (entry.isDirectory()) {
        await visit(path);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      if (files.length >= MAX_FILES) {
        throw new Error(`This skill has more than ${MAX_FILES} files.`);
      }
      files.push({
        path,
        executable:
          entry.isFile() && ((await lstat(absolute)).mode & 0o111) !== 0,
        content: entry.isFile()
          ? await readFile(absolute)
          : Buffer.from(`-> ${await readlink(absolute)}`),
      });
    }
  }
  await visit("");
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export async function hashFolder(root: string): Promise<string> {
  const hash = createHash("sha256");
  for (const { path, executable, content } of await readFiles(root)) {
    hash.update(JSON.stringify([path, executable, content.length]));
    hash.update(content);
  }
  return hash.digest("hex");
}

/** A copy without .git; links stay links, and APFS shares the bytes. */
export async function copyFolder(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, {
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true,
    filter: (source) => source === from || !IGNORED.has(basename(source)),
    mode: constants.COPYFILE_FICLONE,
  });
}

/** Puts a copy of `from` at `to`, replacing what is there in one step. */
export async function replaceFolder(from: string, to: string): Promise<void> {
  const next = join(STAGING, randomUUID());
  const previous = join(STAGING, randomUUID());
  try {
    await copyFolder(from, next);
    const replacing = await exists(to);
    // A skill the user keeps in git stays a repository.
    const git = join(to, ".git");
    if (await exists(git)) {
      await cp(git, join(next, ".git"), {
        recursive: true,
        verbatimSymlinks: true,
      });
    }
    if (replacing) await rename(to, previous);
    try {
      await mkdir(dirname(to), { recursive: true });
      await rename(next, to);
    } catch (cause) {
      if (replacing) await rename(previous, to);
      throw cause;
    }
  } finally {
    await rm(next, { recursive: true, force: true });
    if (await exists(to)) await rm(previous, { recursive: true, force: true });
  }
}

export const fileChangeSchema = z.object({
  path: z.string(),
  status: z.enum(["added", "removed", "changed"]),
  executable: z.boolean(),
  /** null when the file is not text, or too long to show. */
  patch: z.string().nullable(),
});
export type FileChange = z.infer<typeof fileChangeSchema>;

const isText = (content: Buffer | undefined) =>
  content === undefined ||
  (content.length <= MAX_TEXT && !content.subarray(0, 8000).includes(0));

/** Compares two files on disk; git exits with 1 when they differ. */
function diffFiles(before: string, after: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv", "--", before, after],
      { cwd: "/", maxBuffer: 4 * MAX_TEXT, timeout: 10_000 },
      (error, stdout) => {
        if (error !== null && error.code !== 1) reject(error);
        else resolve(stdout.slice(Math.max(stdout.indexOf("\n@@ ") + 1, 0)));
      },
    );
  });
}

/** What changes when `after` takes the place of `before` (null: nothing yet). */
export async function compareFolders(
  before: string | null,
  after: string,
): Promise<FileChange[]> {
  const old = new Map(
    (before === null ? [] : await readFiles(before)).map((f) => [f.path, f]),
  );
  const next = new Map((await readFiles(after)).map((f) => [f.path, f]));
  const changes: FileChange[] = [];
  for (const path of [...new Set([...old.keys(), ...next.keys()])].sort(
    // SKILL.md first: it is what agents follow.
    (a, b) =>
      Number(b === "SKILL.md") - Number(a === "SKILL.md") || (a < b ? -1 : 1),
  )) {
    const was = old.get(path);
    const is = next.get(path);
    if (
      was !== undefined &&
      is !== undefined &&
      was.executable === is.executable &&
      was.content.equals(is.content)
    ) {
      continue;
    }
    const status =
      was === undefined ? "added" : is === undefined ? "removed" : "changed";
    const showable =
      changes.length < MAX_DIFFS && isText(was?.content) && isText(is?.content);
    changes.push({
      path,
      status,
      executable: (is ?? was)!.executable,
      patch: showable
        ? await diffFiles(
            was === undefined ? "/dev/null" : join(before!, path),
            is === undefined ? "/dev/null" : join(after, path),
          )
        : null,
    });
  }
  return changes;
}

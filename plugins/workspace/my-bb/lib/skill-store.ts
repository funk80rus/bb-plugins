// Saved versions and the trash of the user's skills, as plain folders in
// ~/.agents/skills-backups, so they can be read without bb.
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  BACKUPS,
  compareFolders,
  copyFolder,
  exists,
  hashFolder,
  replaceFolder,
} from "./skill-files";
import { createSkillSources, skillSourceSchema } from "./skill-sources";
import { folders, type SkillSwitch } from "./skill-switch";

const TRASH = join(BACKUPS, "trash");
const KEPT_VERSIONS = 20;

/** Sorts by time; also the name of a folder. */
const idSchema = z.string().regex(/^\d{8}T\d{9}Z-[0-9a-f]{4}$/);
const newId = () =>
  `${new Date().toISOString().replace(/[-:.]/g, "")}-${randomUUID().slice(0, 4)}`;

export const versionSchema = z.object({
  id: idSchema,
  /** What happened right after this copy was taken. */
  reason: z.string(),
  createdAt: z.string(),
  hash: z.string(),
});
export type Version = z.infer<typeof versionSchema>;

const trashFileSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string().nullable(),
  filePath: z.string(),
  on: z.boolean(),
  deletedAt: z.string(),
  source: skillSourceSchema.nullable(),
});
export const trashedSkillSchema = trashFileSchema.omit({ source: true });
export type TrashedSkill = z.infer<typeof trashedSkillSchema>;

/** Reads every readable entry; a broken one is left alone on disk. */
async function readEntries<T>(
  folder: string,
  file: string,
  schema: z.ZodType<T>,
): Promise<T[]> {
  const names = (await exists(folder)) ? await readdir(folder) : [];
  const entries = await Promise.all(
    names
      .filter((name) => idSchema.safeParse(name).success)
      .sort()
      .reverse()
      .map(async (name) => {
        try {
          const text = await readFile(join(folder, name, file), "utf8");
          return schema.parse(JSON.parse(text));
        } catch {
          return null;
        }
      }),
  );
  return entries.filter((entry) => entry !== null);
}

export function createSkillStore(bb: BbPluginApi, skills: SkillSwitch) {
  const sources = createSkillSources(bb);
  const historyOf = (filePath: string) =>
    join(
      BACKUPS,
      "history",
      `${basename(dirname(filePath))}-${createHash("sha256").update(filePath).digest("hex").slice(0, 8)}`,
    );
  const versions = (filePath: string): Promise<Version[]> =>
    readEntries(historyOf(filePath), "version.json", versionSchema);

  /** Copies the skill as it is now, unless the last version is the same. */
  async function saveVersion(
    filePath: string,
    reason: string,
  ): Promise<boolean> {
    const { folder } = await skills.find(filePath);
    const saved = await versions(filePath);
    const hash = await hashFolder(folder);
    if (saved[0]?.hash === hash) return false;
    const version: Version = {
      id: newId(),
      reason,
      createdAt: new Date().toISOString(),
      hash,
    };
    const target = join(historyOf(filePath), version.id);
    await copyFolder(folder, join(target, "files"));
    await writeFile(join(target, "version.json"), JSON.stringify(version));
    for (const { id } of saved.slice(KEPT_VERSIONS - 1)) {
      await rm(join(historyOf(filePath), id), { recursive: true, force: true });
    }
    return true;
  }

  const versionFiles = async (filePath: string, id: string) => {
    const files = join(historyOf(filePath), idSchema.parse(id), "files");
    if (!(await exists(files))) throw new Error("This version no longer exists.");
    return files;
  };

  async function diffVersion(filePath: string, id: string) {
    const { folder } = await skills.find(filePath);
    return compareFolders(folder, await versionFiles(filePath, id));
  }

  async function restoreVersion(filePath: string, id: string): Promise<void> {
    const { folder } = await skills.find(filePath);
    // Saving may drop the oldest version, so the copy is staged by then.
    const files = await versionFiles(filePath, id);
    const staged = join(BACKUPS, "staging", randomUUID());
    await copyFolder(files, staged);
    try {
      await saveVersion(filePath, "Before restoring an older version");
      await replaceFolder(staged, folder);
    } finally {
      await rm(staged, { recursive: true, force: true });
    }
  }

  async function read(filePath: string) {
    const { folder } = await skills.find(filePath);
    const content = await readFile(join(folder, "SKILL.md"), "utf8");
    return { content, revision: revisionOf(content) };
  }

  async function save(filePath: string, content: string, revision: string) {
    const { folder } = await skills.find(filePath);
    if ((await read(filePath)).revision !== revision) {
      throw new Error(
        "The file changed since you opened it. Copy your text and open the skill again.",
      );
    }
    await saveVersion(filePath, "Before an edit in My BB");
    const file = join(folder, "SKILL.md");
    // Written next to the skill's files, then swapped in whole.
    await writeFile(`${file}.tmp`, content);
    await rename(`${file}.tmp`, file);
  }

  const trash = () => readEntries(TRASH, "skill.json", trashFileSchema);

  async function moveToTrash(filePath: string): Promise<void> {
    const { name, description, on, place } = await skills.find(filePath);
    const id = newId();
    const target = join(TRASH, id);
    await mkdir(target, { recursive: true });
    await writeFile(
      join(target, "skill.json"),
      JSON.stringify({
        id,
        name,
        description,
        filePath,
        on,
        deletedAt: new Date().toISOString(),
        source: (await sources.read())[filePath] ?? null,
      }),
    );
    try {
      await rename(place, join(target, "files"));
    } catch (cause) {
      await rm(target, { recursive: true, force: true });
      throw cause;
    }
    await skills.forget(filePath);
    await sources.set(filePath, null);
  }

  async function findTrashed(id: string) {
    const skill = (await trash()).find((item) => item.id === id);
    if (skill === undefined) throw new Error("This skill is not in the trash.");
    return skill;
  }

  async function restoreFromTrash(id: string): Promise<void> {
    const skill = await findTrashed(id);
    const places = folders(skill.filePath);
    for (const place of [places.on, places.off]) {
      if (await exists(place)) {
        throw new Error(
          `There is already a skill at ${place}. Delete or rename it first.`,
        );
      }
    }
    const target = skill.on ? places.on : places.off;
    await mkdir(dirname(target), { recursive: true });
    await rename(join(TRASH, id, "files"), target);
    if (!skill.on) await skills.remember(skill);
    if (skill.source !== null) await sources.set(skill.filePath, skill.source);
    await rm(join(TRASH, id), { recursive: true, force: true });
  }

  async function deleteForever(id: string): Promise<void> {
    const { filePath } = await findTrashed(id);
    await rm(join(TRASH, id), { recursive: true, force: true });
    const places = folders(filePath);
    const inUse =
      (await exists(places.on)) ||
      (await exists(places.off)) ||
      (await trash()).some((item) => item.filePath === filePath);
    if (!inUse) await rm(historyOf(filePath), { recursive: true, force: true });
  }

  return {
    sources,
    versions,
    saveVersion,
    diffVersion,
    restoreVersion,
    read,
    save,
    trash: async (): Promise<TrashedSkill[]> =>
      (await trash()).map(({ source: _source, ...skill }) => skill),
    moveToTrash,
    restoreFromTrash,
    deleteForever,
  };
}
export type SkillStore = ReturnType<typeof createSkillStore>;

const revisionOf = (content: string) =>
  createHash("sha256").update(content).digest("hex");

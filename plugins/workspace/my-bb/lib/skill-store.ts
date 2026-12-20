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
  readFrontmatter,
  replaceFolder,
} from "./skill-files";
import { createSkillSources, skillSourceSchema } from "./skill-sources";
import { folders, type SkillSwitch } from "./skill-switch";

const TRASH = join(BACKUPS, "trash");
/** Unnamed versions kept per skill; named ones are never dropped. */
const KEPT_VERSIONS = 20;

/** Sorts by time; also the name of a folder. */
const idSchema = z.string().regex(/^\d{8}T\d{9}Z-[0-9a-f]{4}$/);
const newId = () =>
  `${new Date().toISOString().replace(/[-:.]/g, "")}-${randomUUID().slice(0, 4)}`;

export const versionLabelSchema = z.string().trim().min(1).max(40);

export const versionSchema = z.object({
  id: idSchema,
  /** What happened right after this copy was taken. */
  reason: z.string(),
  createdAt: z.string(),
  hash: z.string(),
  /** A name the user gave it, such as "3.1". Unique per skill. */
  label: versionLabelSchema.optional(),
});
export type Version = z.infer<typeof versionSchema>;

export const listedVersionSchema = versionSchema.extend({
  /** The label, else the version the skill's own text names. */
  title: z.string().nullable(),
  /** The skill's files are this version now, so agents run it. */
  active: z.boolean(),
});
export type ListedVersion = z.infer<typeof listedVersionSchema>;

export const skillVersionsSchema = z.object({
  versions: z.array(listedVersionSchema),
  /** The files agents run now. */
  current: z.object({ title: z.string().nullable(), saved: z.boolean() }),
});
export type SkillVersions = z.infer<typeof skillVersionsSchema>;

/** "4.0" from a version field, or from "… v4.0 …" in the description. */
async function detectVersion(folder: string): Promise<string | null> {
  const text = await readFile(join(folder, "SKILL.md"), "utf8").catch(() => "");
  const { version, description } = readFrontmatter(text);
  if (version !== "") return version.slice(0, 40);
  return /\b(?:v|version\s+)(\d+(?:\.\d+)+)\b/i.exec(description)?.[1] ?? null;
}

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

  const writeVersion = (filePath: string, version: Version) =>
    writeFile(
      join(historyOf(filePath), version.id, "version.json"),
      JSON.stringify(version),
    );

  /** Gives `label` to one version and takes it from any other. */
  async function setLabel(
    filePath: string,
    id: string,
    label: string | null,
  ): Promise<void> {
    const saved = await versions(filePath);
    const version = saved.find((item) => item.id === id);
    if (version === undefined) throw new Error("This version no longer exists.");
    const name = label === null ? null : versionLabelSchema.parse(label);
    for (const other of saved) {
      if (other.id !== id && name !== null && other.label === name) {
        const { label: _taken, ...rest } = other;
        await writeVersion(filePath, rest);
      }
    }
    const { label: _old, ...rest } = version;
    await writeVersion(filePath, name === null ? rest : { ...rest, label: name });
  }

  /**
   * Copies the skill as it is now, or the folder `from`, unless a saved
   * version already has the same files; then it only takes the label.
   */
  async function saveVersion(
    filePath: string,
    reason: string,
    options: { label?: string; from?: string } = {},
  ): Promise<boolean> {
    const source = options.from ?? (await skills.find(filePath)).folder;
    const saved = await versions(filePath);
    const hash = await hashFolder(source);
    const same = saved.find((item) => item.hash === hash);
    if (same !== undefined) {
      if (options.label !== undefined && same.label !== options.label) {
        await setLabel(filePath, same.id, options.label);
      }
      return false;
    }
    const version: Version = {
      id: newId(),
      reason,
      createdAt: new Date().toISOString(),
      hash,
    };
    await copyFolder(source, join(historyOf(filePath), version.id, "files"));
    await writeVersion(filePath, version);
    if (options.label !== undefined) {
      await setLabel(filePath, version.id, options.label);
    }
    const unnamed = saved.filter((item) => item.label === undefined);
    for (const { id } of unnamed.slice(KEPT_VERSIONS - 1)) {
      await rm(join(historyOf(filePath), id), { recursive: true, force: true });
    }
    return true;
  }

  const versionFiles = async (filePath: string, id: string) => {
    const files = join(historyOf(filePath), idSchema.parse(id), "files");
    if (!(await exists(files))) throw new Error("This version no longer exists.");
    return files;
  };

  /** Every saved version, newest first, and which one agents run now. */
  async function listVersions(filePath: string): Promise<SkillVersions> {
    const { folder } = await skills.find(filePath);
    const [saved, hash, title] = await Promise.all([
      versions(filePath),
      hashFolder(folder),
      detectVersion(folder),
    ]);
    // Older copies may share files; the newest of them is the active one.
    const activeId = saved.find((item) => item.hash === hash)?.id;
    const listed = await Promise.all(
      saved.map(async (version) => ({
        ...version,
        title:
          version.label ??
          (await detectVersion(join(historyOf(filePath), version.id, "files"))),
        active: version.id === activeId,
      })),
    );
    return {
      versions: listed,
      current: {
        title: listed.find((item) => item.active)?.title ?? title,
        saved: activeId !== undefined,
      },
    };
  }

  async function diffVersion(filePath: string, id: string) {
    const { folder } = await skills.find(filePath);
    return compareFolders(folder, await versionFiles(filePath, id));
  }

  /**
   * Makes a saved version the one agents run: the same folder and the same
   * command, with that version's files. The files there now are saved first.
   */
  async function switchVersion(filePath: string, id: string): Promise<void> {
    const { folder } = await skills.find(filePath);
    const files = await versionFiles(filePath, id);
    const chosen = (await listVersions(filePath)).versions.find(
      (item) => item.id === id,
    );
    if (chosen?.active) return;
    // Saving may drop the oldest unnamed version, so the copy is staged first.
    const staged = join(BACKUPS, "staging", randomUUID());
    await copyFolder(files, staged);
    try {
      await saveVersion(
        filePath,
        `Before switching to ${chosen?.title ?? "an older version"}`,
      );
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
    listVersions,
    saveVersion,
    setLabel,
    diffVersion,
    switchVersion,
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
